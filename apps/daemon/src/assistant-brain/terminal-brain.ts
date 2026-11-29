import { closeSync, existsSync, openSync, readSync, statSync } from 'node:fs';
import type { Brain, BrainEvent, BrainTurn } from '@crowd-control/assistant-runtime';
import type { SpeechLanguage } from '@crowd-control/assistant-gate';
import type { AssistantCommand, ProposalItem, UserUtterance } from '@crowd-control/protocol';
import type { CommandChannel } from './command-channel.ts';
import { heldSentence, restOnScreen } from './service-speech.ts';
import { spokenPart } from './spoken-answer.ts';

export const TERMINAL_CLOSED = 'O terminal da conversa fechou no meio da resposta.';
export const NOT_TYPED = 'A fala não chegou ao terminal da conversa.';
export const SERVICE_MARK = '[Aviso do serviço]';
const POLL_MS = 100;
const READ_CHUNK_BYTES = 64 * 1024; // 64 KB

export interface TerminalReport {
  permissionMode?: string | null;
  effort?: string | null;
}

export interface TerminalPrompt extends TerminalReport {
  prompt: string;
  transcriptPath: string | null;
}

export interface TerminalStop extends TerminalReport {
  transcriptPath: string | null;
}

export interface TerminalSeen {
  model?: string;
  effort?: string;
  permissionMode?: string;
}

export type TypingTarget =
  | { kind: 'terminal'; terminalId: string }
  | { kind: 'session'; sessionId: string }
  | { kind: 'unreachable'; message: string };

export function terminalTarget(terminalId: string | null): TypingTarget | null {
  return terminalId === null ? null : { kind: 'terminal', terminalId };
}

export interface TerminalBrainOptions {
  target: () => TypingTarget | null;
  language?: () => SpeechLanguage;
  commands: CommandChannel;
  gate: {
    startTurn: (utterance: UserUtterance | null, typed?: string | null) => void;
    items: () => ProposalItem[];
  };
  utteranceFor: (text: string) => UserUtterance | null;
  noticeFor: (utterance: UserUtterance) => Promise<string | null>;
  context?: () => Promise<string>;
  attach?: (words: string) => Promise<string | null>;
  waitsForYou: () => boolean;
  mask?: (text: string) => string;
  every?: (delayMs: number, task: () => void) => () => void;
  seen?: (seen: TerminalSeen) => void;
}

export interface TerminalBrain extends Brain {
  prompted: (prompt: TerminalPrompt) => Promise<string | null>;
  stopped: (stop: TerminalStop) => void;
  closed: () => void;
  serviceTurn: (notice: string) => boolean;
  busy: () => boolean;
}

type Origin = 'voice' | 'typed' | 'service';

interface OpenTurn {
  id: string;
  origin: Origin;
  follower: TranscriptFollower | null;
  spokenLength: number;
  leftOut: boolean;
  heldBefore: ReadonlySet<string>;
}

interface TranscriptLine {
  type?: unknown;
  isSidechain?: unknown;
  uuid?: unknown;
  message?: { content?: unknown; model?: unknown };
}

export function mainThreadModel(line: string): string | null {
  try {
    const entry = JSON.parse(line) as TranscriptLine;
    if (entry.type !== 'assistant' || entry.isSidechain === true) return null;
    const model = entry.message?.model;
    return typeof model === 'string' && model !== '' ? model : null;
  } catch {
    return null;
  }
}

export function mainThreadTexts(line: string): { key: string; text: string }[] {
  let entry: TranscriptLine;
  try {
    entry = JSON.parse(line) as TranscriptLine;
  } catch {
    return [];
  }
  if (entry.type !== 'assistant' || entry.isSidechain === true) return [];
  const content = entry.message?.content;
  if (!Array.isArray(content)) return [];
  const uuid = typeof entry.uuid === 'string' ? entry.uuid : line;
  return content.flatMap((block: unknown, index) => {
    const typed = block as { type?: unknown; text?: unknown };
    return typed.type === 'text' && typeof typed.text === 'string' && typed.text.trim() !== ''
      ? [{ key: `${uuid}:${String(index)}`, text: typed.text }]
      : [];
  });
}

export class TranscriptFollower {
  private offset: number;
  private partial = '';
  private readonly seen = new Set<string>();
  private model: string | null = null;

  get lastModel(): string | null {
    return this.model;
  }

  constructor(private readonly path: string) {
    this.offset = existsSync(path) ? statSync(path).size : 0;
  }

  read(): string[] {
    if (!existsSync(this.path)) return [];
    const size = statSync(this.path).size;
    if (size <= this.offset) return [];
    const descriptor = openSync(this.path, 'r');
    const chunks: Buffer[] = [];
    try {
      while (this.offset < size) {
        const buffer = Buffer.alloc(Math.min(READ_CHUNK_BYTES, size - this.offset));
        const read = readSync(descriptor, buffer, 0, buffer.length, this.offset);
        if (read === 0) break;
        chunks.push(buffer.subarray(0, read));
        this.offset += read;
      }
    } finally {
      closeSync(descriptor);
    }
    const lines = (this.partial + Buffer.concat(chunks).toString('utf8')).split('\n');
    this.partial = lines.pop() ?? '';
    for (const line of lines) this.model = mainThreadModel(line) ?? this.model;
    return lines.flatMap((line) =>
      mainThreadTexts(line)
        .filter((block) => !this.seen.has(block.key))
        .map((block) => {
          this.seen.add(block.key);
          return block.text;
        }),
    );
  }
}

const interval = (delayMs: number, task: () => void) => {
  const handle = setInterval(task, delayMs);
  handle.unref();
  return () => {
    clearInterval(handle);
  };
};

function heldIds(items: readonly ProposalItem[]): Set<string> {
  return new Set(
    items
      .filter((item) => item.state === 'proposed' || item.state === 'shown')
      .map((item) => item.id),
  );
}

function sameWords(left: string, right: string): boolean {
  const normal = (text: string) => text.replace(/\s+/gu, ' ').trim();
  return normal(left) === normal(right);
}

export function createTerminalBrain(options: TerminalBrainOptions): TerminalBrain {
  const listeners = new Set<(event: BrainEvent) => void>();
  const mask = options.mask ?? ((text: string) => text);
  const language = options.language ?? ((): SpeechLanguage => 'pt-BR');
  const every = options.every ?? interval;
  const typedVoice: { turnId: string; text: string }[] = [];
  const typedNotices: string[] = [];
  let turn: OpenTurn | null = null;
  let stopPolling: () => void = () => undefined;
  let lastContext: string | null = null;
  let typedTurns = 0;

  const emit = (event: BrainEvent) => {
    for (const listener of listeners) listener(event);
  };

  const speak = (open: OpenTurn, text: string) => {
    emit({
      kind: 'piece',
      turnId: open.id,
      text: mask(open.spokenLength > 0 ? ` ${text}` : text),
    });
    open.spokenLength += text.length;
  };

  const take = (open: OpenTurn, block: string) => {
    const part = spokenPart(block, open.spokenLength);
    if (part.leftOut) open.leftOut = true;
    if (part.text !== '') speak(open, part.text);
  };

  let reportedModel: string | null = null;

  const readNew = () => {
    const open = turn;
    if (open?.follower == null) return;
    for (const block of open.follower.read()) take(open, block);
    const model = open.follower.lastModel;
    if (model !== null && model !== reportedModel) {
      reportedModel = model;
      options.seen?.({ model });
    }
  };

  const report = (from: TerminalReport) => {
    const seen: TerminalSeen = {
      ...(from.effort ? { effort: from.effort } : {}),
      ...(from.permissionMode ? { permissionMode: from.permissionMode } : {}),
    };
    if (seen.effort !== undefined || seen.permissionMode !== undefined) options.seen?.(seen);
  };

  const run = (command: AssistantCommand) => options.commands.run(command);

  const fail = (turnId: string, reason: string) => {
    if (turn?.id === turnId) {
      stopPolling();
      turn = null;
    }
    emit({ kind: 'failed', turnId, reason: mask(reason) });
  };

  const typedInto = (target: TypingTarget | null, text: string) => {
    if (target === null) return Promise.resolve({ outcome: 'failed' as const, message: NOT_TYPED });
    if (target.kind === 'unreachable') {
      return Promise.resolve({ outcome: 'failed' as const, message: target.message });
    }
    return target.kind === 'terminal'
      ? run({ kind: 'type_into_terminal', terminalId: target.terminalId, text })
      : run({ kind: 'type_into_session', sessionId: target.sessionId, text });
  };

  const typeIn = async (text: string, turnId: string | null) => {
    const result = await typedInto(options.target(), text);
    if (result.outcome !== 'done' && turnId !== null) {
      const index = typedVoice.findIndex((each) => each.turnId === turnId);
      if (index >= 0) typedVoice.splice(index, 1);
      fail(turnId, result.message ?? NOT_TYPED);
    }
  };

  const finish = () => {
    const open = turn;
    if (open === null) return;
    stopPolling();
    readNew();
    const proposed = options.gate
      .items()
      .filter((item) => item.state === 'proposed' && !open.heldBefore.has(item.id));
    for (const item of proposed) speak(open, heldSentence(item.spoken, language()));
    if (open.leftOut) speak(open, restOnScreen(language()));
    turn = null;
    emit({ kind: 'done', turnId: open.id, waitsForYou: options.waitsForYou() });
  };

  async function contextNow(): Promise<string | null> {
    const context = options.context ? await options.context() : null;
    const changed = context !== null && context !== lastContext;
    lastContext = context;
    return changed ? context : null;
  }

  function originOf(prompt: string): { id: string; origin: Origin; text: string } {
    const voice = typedVoice.findIndex((each) => sameWords(each.text, prompt));
    if (voice >= 0) {
      const [found] = typedVoice.splice(voice, 1);
      return { id: found?.turnId ?? '', origin: 'voice', text: prompt };
    }
    const notice = typedNotices.findIndex((each) => sameWords(each, prompt));
    if (notice >= 0) {
      typedNotices.splice(notice, 1);
      typedTurns += 1;
      return { id: `terminal-service-${String(typedTurns)}`, origin: 'service', text: prompt };
    }
    typedTurns += 1;
    return { id: `terminal-typed-${String(typedTurns)}`, origin: 'typed', text: prompt };
  }

  return {
    listen: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    send: (brainTurn: BrainTurn) => {
      const utterance = options.utteranceFor(brainTurn.text);
      options.gate.startTurn(utterance, utterance === null ? brainTurn.text : null);
      typedVoice.push({ turnId: brainTurn.turnId, text: brainTurn.text });
      void typeIn(brainTurn.text, brainTurn.turnId);
    },
    interrupt: (turnId) => {
      const target = options.target();
      if (turn?.id !== turnId || target === null || target.kind === 'unreachable') return;
      void run(
        target.kind === 'terminal'
          ? { kind: 'interrupt_terminal', terminalId: target.terminalId }
          : { kind: 'interrupt_session', sessionId: target.sessionId },
      );
    },
    prompted: async ({ prompt, transcriptPath, ...reported }) => {
      report(reported);
      if (turn !== null) finish();
      const { id, origin, text } = originOf(prompt);
      const utterance = origin === 'voice' ? options.utteranceFor(text) : null;
      if (origin === 'typed') options.gate.startTurn(null, text);
      if (origin === 'service') options.gate.startTurn(null);
      turn = {
        id,
        origin,
        follower: transcriptPath === null ? null : new TranscriptFollower(transcriptPath),
        spokenLength: 0,
        leftOut: false,
        heldBefore: heldIds(options.gate.items()),
      };
      if (origin !== 'voice') {
        emit({
          kind: 'started',
          turnId: id,
          text: mask(text),
          source: origin === 'typed' ? 'typed' : 'service',
        });
      }
      stopPolling();
      stopPolling = every(POLL_MS, readNew);
      const words = origin === 'service' ? null : text;
      const [context, decided, cards] = await Promise.all([
        contextNow(),
        utterance === null ? Promise.resolve(null) : options.noticeFor(utterance),
        words !== null && options.attach ? options.attach(words) : Promise.resolve(null),
      ]);
      const parts = [context, decided, cards].filter((part): part is string => part !== null);
      return parts.length === 0 ? null : mask(parts.join('\n\n'));
    },
    stopped: (stop) => {
      report(stop);
      finish();
    },
    closed: () => {
      for (const waiting of typedVoice.splice(0)) fail(waiting.turnId, TERMINAL_CLOSED);
      typedNotices.splice(0);
      if (turn !== null) fail(turn.id, TERMINAL_CLOSED);
      lastContext = null;
    },
    serviceTurn: (notice) => {
      const target = options.target();
      if (target === null || target.kind === 'unreachable') return false;
      const text = `${SERVICE_MARK} ${notice}`;
      typedNotices.push(text);
      void typeIn(text, null);
      return true;
    },
    busy: () => turn !== null || typedVoice.length > 0 || typedNotices.length > 0,
  };
}
