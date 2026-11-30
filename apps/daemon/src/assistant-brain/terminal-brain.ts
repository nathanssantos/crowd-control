import { closeSync, existsSync, openSync, readSync, statSync } from 'node:fs';
import type { SummarizeAnswer } from '@crowd-control/assistant-brain';
import type { Brain, BrainEvent, BrainTurn } from '@crowd-control/assistant-runtime';
import type { SpeechLanguage } from '@crowd-control/assistant-gate';
import type { AssistantCommand, ProposalItem, UserUtterance } from '@crowd-control/protocol';
import type { CommandChannel } from './command-channel.ts';
import { heldSentence } from './service-speech.ts';
import {
  firstSentences,
  immediateFinalAnswer,
  type SpokenPart,
  spokenPart,
  summarizedFinalAnswer,
} from './spoken-answer.ts';

export const TERMINAL_CLOSED = 'O terminal da conversa fechou no meio da resposta.';
export const NOT_TYPED = 'A fala não chegou ao terminal da conversa.';
export const SERVICE_MARK = '[Aviso do serviço]';
export const NO_ANSWER_TEXT = 'Não achei o texto da resposta. Ela está no terminal da conversa.';
export const STOP_TEXT_WAIT_MS = 2000;
const SENTENCES_PER_BLOCK = 2;
const POLL_MS = 100;
const ENGINE_MESSAGE = '<';
const PERSON_SOURCE = 'user';
const LOOP_TICK_MARK = '⏳';
const DEFAULT_TURN_ID_PREFIX = 'terminal';
const READ_CHUNK_BYTES = 64 * 1024; // 64 KB

export interface TerminalReport {
  permissionMode?: string | null;
  effort?: string | null;
}

export interface TerminalPrompt extends TerminalReport {
  prompt: string;
  transcriptPath: string | null;
  source?: string | null;
}

export interface TerminalStop extends TerminalReport {
  transcriptPath: string | null;
  lastMessage?: string | null;
  backgroundWork?: boolean;
  scheduledPrompts?: string[] | null;
}

export function scheduledPromptsOf(sessionCrons: unknown): string[] | null {
  if (!Array.isArray(sessionCrons)) return null;
  return sessionCrons.flatMap((cron: unknown) => {
    const prompt = (cron as { prompt?: unknown } | null)?.prompt;
    return typeof prompt === 'string' ? [prompt] : [];
  });
}

function typedByThePerson(prompt: Pick<TerminalPrompt, 'prompt' | 'source'>): boolean {
  if (prompt.source !== undefined && prompt.source !== null) return prompt.source === PERSON_SOURCE;
  return !prompt.prompt.trimStart().startsWith(ENGINE_MESSAGE);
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
  warn?: (message: string) => void;
  speech?: 'opening_of_each_block' | 'final_answer';
  summarize?: SummarizeAnswer;
  turnIdPrefix?: string;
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
  text: string;
  follower: TranscriptFollower | null;
  spokenLength: number;
  heldBefore: ReadonlySet<string>;
  taken: string[];
  finalText: string | null;
  loopBookkeeping: boolean;
}

interface TranscriptLine {
  type?: unknown;
  isSidechain?: unknown;
  uuid?: unknown;
  message?: { content?: unknown; model?: unknown; stop_reason?: unknown };
}

const STILL_WORKING = 'tool_use';
const NO_MODEL_ANSWERED = '<synthetic>';
const INTERRUPTED_BY_THE_PERSON = '[Request interrupted by user';

function textsOf(content: unknown): string[] {
  if (typeof content === 'string') return [content];
  if (!Array.isArray(content)) return [];
  return content.flatMap((block: unknown) => {
    const typed = block as { type?: unknown; text?: unknown };
    return typed.type === 'text' && typeof typed.text === 'string' ? [typed.text] : [];
  });
}

function mainThreadInterrupted(line: string): boolean {
  try {
    const entry = JSON.parse(line) as TranscriptLine;
    if (entry.type !== 'user' || entry.isSidechain === true) return false;
    return textsOf(entry.message?.content).some((text) =>
      text.trimStart().startsWith(INTERRUPTED_BY_THE_PERSON),
    );
  } catch {
    return false;
  }
}

function mainThreadTurnEnded(line: string): boolean {
  try {
    const entry = JSON.parse(line) as TranscriptLine;
    if (entry.type !== 'assistant' || entry.isSidechain === true) return false;
    const reason = entry.message?.stop_reason;
    return typeof reason === 'string' && reason !== STILL_WORKING;
  } catch {
    return false;
  }
}

export function mainThreadModel(line: string): string | null {
  try {
    const entry = JSON.parse(line) as TranscriptLine;
    if (entry.type !== 'assistant' || entry.isSidechain === true) return null;
    const model = entry.message?.model;
    return typeof model === 'string' && model !== '' && model !== NO_MODEL_ANSWERED ? model : null;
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

class TranscriptFollower {
  private offset: number;
  private partial = '';
  private readonly seen = new Set<string>();
  private model: string | null = null;
  private ended = false;
  private interrupted = false;

  get lastModel(): string | null {
    return this.model;
  }

  get sawTheTurnEnd(): boolean {
    return this.ended;
  }

  get sawTheInterrupt(): boolean {
    return this.interrupted;
  }

  constructor(private readonly path: string) {
    this.offset = existsSync(path) ? statSync(path).size : 0;
  }

  read(): { text: string; endsTurn: boolean }[] {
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
    for (const line of lines) {
      this.model = mainThreadModel(line) ?? this.model;
      if (mainThreadTurnEnded(line)) this.ended = true;
      if (mainThreadInterrupted(line)) this.interrupted = true;
    }
    return lines.flatMap((line) => {
      const endsTurn = mainThreadTurnEnded(line);
      return mainThreadTexts(line)
        .filter((block) => !this.seen.has(block.key))
        .map((block) => {
          this.seen.add(block.key);
          return { text: block.text, endsTurn };
        });
    });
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

function startsAsLoopBookkeeping(text: string): boolean {
  return text.trimStart().startsWith(LOOP_TICK_MARK);
}

interface TypedVoice {
  turnId: string;
  text: string;
  typedWhileBusy: boolean;
}

interface TerminalState {
  turn: OpenTurn | null;
  stopPolling: () => void;
  lastContext: string | null;
  typedTurns: number;
  reportedModel: string | null;
  typedVoice: TypedVoice[];
  typedNotices: string[];
  summarizing: Set<string>;
  scheduledPrompts: string[];
}

interface TerminalParts {
  options: TerminalBrainOptions;
  state: TerminalState;
  listeners: Set<(event: BrainEvent) => void>;
  emit: (event: BrainEvent) => void;
  mask: (text: string) => string;
  language: () => SpeechLanguage;
}

interface TurnSpeech {
  speak: (open: OpenTurn, text: string) => void;
  take: (open: OpenTurn, block: string) => void;
  answered: (open: OpenTurn) => boolean;
  readNew: () => void;
  fail: (turnId: string, reason: string) => void;
  finish: () => void;
  finishWhenTheTextLands: (open: OpenTurn) => void;
}

function createTerminalParts(options: TerminalBrainOptions): TerminalParts {
  const listeners = new Set<(event: BrainEvent) => void>();
  return {
    options,
    state: {
      turn: null,
      stopPolling: () => undefined,
      lastContext: null,
      typedTurns: 0,
      reportedModel: null,
      typedVoice: [],
      typedNotices: [],
      summarizing: new Set(),
      scheduledPrompts: [],
    },
    listeners,
    emit: (event) => {
      for (const listener of listeners) listener(event);
    },
    mask: options.mask ?? ((text: string) => text),
    language: options.language ?? ((): SpeechLanguage => 'pt-BR'),
  };
}

function createSpeaking({ emit, mask }: TerminalParts) {
  const speak = (open: OpenTurn, text: string) => {
    emit({
      kind: 'piece',
      turnId: open.id,
      text: mask(open.spokenLength > 0 ? ` ${text}` : text),
    });
    open.spokenLength += text.length;
  };
  const opening = (open: OpenTurn, block: string) => {
    const part = spokenPart(block, 0);
    const said = firstSentences(part.text, SENTENCES_PER_BLOCK);
    if (said !== '') speak(open, said);
  };
  const speakPart = (open: OpenTurn, part: SpokenPart) => {
    if (part.text !== '') speak(open, part.text);
  };
  return { speak, opening, speakPart };
}

function createReading(parts: TerminalParts, opening: (open: OpenTurn, block: string) => void) {
  const { options, state } = parts;
  const finalAnswerOnly = options.speech === 'final_answer';
  const take = (open: OpenTurn, block: string) => {
    if (!finalAnswerOnly && open.taken.length === 0 && startsAsLoopBookkeeping(block)) {
      open.loopBookkeeping = true;
    }
    if (open.loopBookkeeping) return;
    if (finalAnswerOnly) {
      open.finalText = block;
      return;
    }
    if (open.taken.some((each) => sameWords(each, block))) return;
    open.taken.push(block);
    opening(open, block);
  };
  const readNew = () => {
    const open = state.turn;
    if (open?.follower == null) return;
    for (const block of open.follower.read()) {
      if (!finalAnswerOnly || block.endsTurn) take(open, block.text);
    }
    const model = open.follower.lastModel;
    if (model !== null && model !== state.reportedModel) {
      state.reportedModel = model;
      options.seen?.({ model });
    }
    if (open.follower.sawTheInterrupt) endWithoutSpeaking(parts, open);
  };
  return { take, readNew };
}

function noAnswerWarning(open: OpenTurn): string {
  const cause =
    open.follower === null
      ? 'the hook gave no transcript path'
      : 'the transcript and the stop hook had no text';
  return `the turn ${open.id} ended with no answer text: ${cause}`;
}

type Speak = (open: OpenTurn, text: string) => void;

function createClosing(
  { options, state, emit, language }: TerminalParts,
  { speak, fail }: { speak: Speak; fail: (turnId: string, reason: string) => void },
) {
  return (open: OpenTurn) => {
    const proposed = options.gate
      .items()
      .filter((item) => item.state === 'proposed' && !open.heldBefore.has(item.id));
    for (const item of proposed) speak(open, heldSentence(item.spoken, language()));
    if (open.spokenLength === 0) {
      options.warn?.(noAnswerWarning(open));
      fail(open.id, NO_ANSWER_TEXT);
      return;
    }
    if (state.turn === open) state.turn = null;
    emit({ kind: 'done', turnId: open.id, waitsForYou: options.waitsForYou() });
  };
}

function createFinalAnswer(
  { options, state, mask, language }: TerminalParts,
  {
    speakPart,
    close,
  }: { speakPart: (open: OpenTurn, part: SpokenPart) => void; close: (open: OpenTurn) => void },
) {
  return (open: OpenTurn, final: string) => {
    const { summarize } = options;
    const now = immediateFinalAnswer(final, {
      language: language(),
      canSummarize: summarize !== undefined,
    });
    if (now !== null || summarize === undefined) {
      if (now !== null) speakPart(open, now);
      close(open);
      return;
    }
    if (state.turn === open) state.turn = null;
    state.summarizing.add(open.id);
    const speech = {
      language: language(),
      summarize,
      ...(options.warn ? { warn: options.warn } : {}),
    };
    void summarizedFinalAnswer(mask(final), speech).then((part) => {
      if (!state.summarizing.delete(open.id)) return;
      speakPart(open, part);
      close(open);
    });
  };
}

function endWithoutSpeaking({ state, emit }: TerminalParts, open: OpenTurn): void {
  state.stopPolling();
  state.stopPolling = () => undefined;
  if (state.turn === open) state.turn = null;
  emit({ kind: 'done', turnId: open.id, waitsForYou: false });
}

function createTurnSpeech(parts: TerminalParts): TurnSpeech {
  const { options, state, emit, mask } = parts;
  const { speak, opening, speakPart } = createSpeaking(parts);
  const { take, readNew } = createReading(parts, opening);
  const every = options.every ?? interval;
  const fail = (turnId: string, reason: string) => {
    if (state.turn?.id === turnId) {
      state.stopPolling();
      state.turn = null;
    }
    emit({ kind: 'failed', turnId, reason: mask(reason) });
  };
  const close = createClosing(parts, { speak, fail });
  const speakTheFinalAnswer = createFinalAnswer(parts, { speakPart, close });
  const finish = () => {
    const open = state.turn;
    if (open === null) return;
    state.stopPolling();
    readNew();
    if (state.turn !== open) return;
    const final = open.finalText;
    open.finalText = null;
    if (open.loopBookkeeping || (final !== null && startsAsLoopBookkeeping(final))) {
      endWithoutSpeaking(parts, open);
      return;
    }
    if (final === null) close(open);
    else speakTheFinalAnswer(open, final);
  };
  const finishWhenTheTextLands = (open: OpenTurn) => {
    state.stopPolling();
    let waited = 0;
    state.stopPolling = every(POLL_MS, () => {
      readNew();
      waited += POLL_MS;
      if (open.follower?.sawTheTurnEnd === true || waited >= STOP_TEXT_WAIT_MS) finish();
    });
  };
  const answered = (open: OpenTurn) =>
    open.spokenLength > 0 || open.finalText !== null || open.loopBookkeeping;
  return { speak, take, answered, readNew, fail, finish, finishWhenTheTextLands };
}

function reportSeen(options: TerminalBrainOptions, from: TerminalReport): void {
  const seen: TerminalSeen = {
    ...(from.effort ? { effort: from.effort } : {}),
    ...(from.permissionMode ? { permissionMode: from.permissionMode } : {}),
  };
  if (seen.effort !== undefined || seen.permissionMode !== undefined) options.seen?.(seen);
}

function typedInto(
  commands: CommandChannel,
  { target, text }: { target: TypingTarget | null; text: string },
) {
  if (target === null) return Promise.resolve({ outcome: 'failed' as const, message: NOT_TYPED });
  if (target.kind === 'unreachable') {
    return Promise.resolve({ outcome: 'failed' as const, message: target.message });
  }
  return target.kind === 'terminal'
    ? commands.run({ kind: 'type_into_terminal', terminalId: target.terminalId, text })
    : commands.run({ kind: 'type_into_session', sessionId: target.sessionId, text });
}

function createTyping({ options, state }: TerminalParts, speech: TurnSpeech) {
  return async (text: string, turnId: string | null) => {
    const result = await typedInto(options.commands, { target: options.target(), text });
    if (result.outcome !== 'done' && turnId !== null) {
      const index = state.typedVoice.findIndex((each) => each.turnId === turnId);
      if (index >= 0) state.typedVoice.splice(index, 1);
      speech.fail(turnId, result.message ?? NOT_TYPED);
    }
  };
}

async function contextNow({ options, state }: TerminalParts): Promise<string | null> {
  const context = options.context ? await options.context() : null;
  const changed = context !== null && context !== state.lastContext;
  state.lastContext = context;
  return changed ? context : null;
}

interface PromptOrigin {
  id: string;
  origin: Origin;
  typedWhileBusy?: boolean;
}

function originOf(
  { state, turnIdPrefix }: { state: TerminalState; turnIdPrefix: string },
  prompt: string,
): PromptOrigin {
  const voice = state.typedVoice.findIndex((each) => sameWords(each.text, prompt));
  if (voice >= 0) {
    const [found] = state.typedVoice.splice(voice, 1);
    return {
      id: found?.turnId ?? '',
      origin: 'voice',
      typedWhileBusy: found?.typedWhileBusy === true,
    };
  }
  const notice = state.typedNotices.findIndex((each) => sameWords(each, prompt));
  state.typedTurns += 1;
  if (notice >= 0) {
    state.typedNotices.splice(notice, 1);
    return { id: `${turnIdPrefix}-service-${String(state.typedTurns)}`, origin: 'service' };
  }
  return { id: `${turnIdPrefix}-typed-${String(state.typedTurns)}`, origin: 'typed' };
}

async function extraContext(
  parts: TerminalParts,
  { utterance, words }: { utterance: UserUtterance | null; words: string | null },
): Promise<string | null> {
  const { options, mask } = parts;
  const [context, decided, cards] = await Promise.all([
    contextNow(parts),
    utterance === null ? Promise.resolve(null) : options.noticeFor(utterance),
    words !== null && options.attach ? options.attach(words) : Promise.resolve(null),
  ]);
  const found = [context, decided, cards].filter((part): part is string => part !== null);
  return found.length === 0 ? null : mask(found.join('\n\n'));
}

function createPrompted(parts: TerminalParts, speech: TurnSpeech): TerminalBrain['prompted'] {
  const { options, state, emit, mask } = parts;
  const every = options.every ?? interval;
  return async ({ prompt, transcriptPath, source, ...reported }) => {
    reportSeen(options, reported);
    if (state.scheduledPrompts.some((scheduled) => sameWords(scheduled, prompt))) {
      if (state.turn !== null) speech.finish();
      return null;
    }
    if (!typedByThePerson({ prompt, source })) return null;
    if (state.turn !== null) speech.finish();
    state.summarizing.clear();
    const turnIdPrefix = options.turnIdPrefix ?? DEFAULT_TURN_ID_PREFIX;
    const { id, origin, typedWhileBusy = false } = originOf({ state, turnIdPrefix }, prompt);
    const utterance = origin === 'voice' ? options.utteranceFor(prompt) : null;
    if (origin === 'typed') options.gate.startTurn(null, prompt);
    if (origin === 'service') options.gate.startTurn(null);
    state.turn = {
      id,
      origin,
      text: mask(prompt),
      follower: transcriptPath === null ? null : new TranscriptFollower(transcriptPath),
      spokenLength: 0,
      heldBefore: heldIds(options.gate.items()),
      taken: [],
      finalText: null,
      loopBookkeeping: false,
    };
    if (origin !== 'voice' || typedWhileBusy) {
      emit({ kind: 'started', turnId: id, text: state.turn.text, source: origin });
    }
    state.stopPolling();
    state.stopPolling = every(POLL_MS, speech.readNew);
    return extraContext(parts, { utterance, words: origin === 'service' ? null : prompt });
  };
}

function createStopped(
  { options, state }: TerminalParts,
  speech: TurnSpeech,
): TerminalBrain['stopped'] {
  return (stop) => {
    reportSeen(options, stop);
    state.scheduledPrompts = stop.scheduledPrompts ?? state.scheduledPrompts;
    const open = state.turn;
    if (open === null) return;
    speech.readNew();
    if (state.turn !== open) return;
    const lastMessage = stop.lastMessage?.trim() ?? '';
    if (lastMessage !== '') speech.take(open, lastMessage);
    if (!speech.answered(open) && stop.backgroundWork === true) return;
    if (lastMessage !== '' || open.follower?.sawTheTurnEnd === true) {
      speech.finish();
      return;
    }
    speech.finishWhenTheTextLands(open);
  };
}

function interruptTarget(target: TypingTarget | null): AssistantCommand | null {
  if (target === null || target.kind === 'unreachable') return null;
  return target.kind === 'terminal'
    ? { kind: 'interrupt_terminal', terminalId: target.terminalId }
    : { kind: 'interrupt_session', sessionId: target.sessionId };
}

function createInterrupt(parts: TerminalParts): TerminalBrain['interrupt'] {
  const { options, state } = parts;
  return (turnId) => {
    state.summarizing.delete(turnId);
    const command = interruptTarget(options.target());
    const open = state.turn;
    if (open?.id !== turnId || command === null) return;
    void options.commands.run(command).then((result) => {
      if (result.outcome === 'done' && state.turn === open) endWithoutSpeaking(parts, open);
    });
  };
}

export function createTerminalBrain(options: TerminalBrainOptions): TerminalBrain {
  const parts = createTerminalParts(options);
  const { state } = parts;
  const speech = createTurnSpeech(parts);
  const typeIn = createTyping(parts, speech);

  return {
    listen: (listener) => {
      parts.listeners.add(listener);
      return () => {
        parts.listeners.delete(listener);
      };
    },
    send: (brainTurn: BrainTurn) => {
      const utterance = options.utteranceFor(brainTurn.text);
      options.gate.startTurn(utterance, utterance === null ? brainTurn.text : null);
      const typedWhileBusy = state.turn !== null || state.typedVoice.length > 0;
      state.typedVoice.push({ turnId: brainTurn.turnId, text: brainTurn.text, typedWhileBusy });
      void typeIn(brainTurn.text, brainTurn.turnId);
    },
    interrupt: createInterrupt(parts),
    prompted: createPrompted(parts, speech),
    stopped: createStopped(parts, speech),
    closed: () => {
      for (const waiting of state.typedVoice.splice(0))
        speech.fail(waiting.turnId, TERMINAL_CLOSED);
      state.typedNotices.splice(0);
      if (state.turn !== null) speech.fail(state.turn.id, TERMINAL_CLOSED);
      state.lastContext = null;
    },
    serviceTurn: (notice) => {
      const target = options.target();
      if (target === null || target.kind === 'unreachable') return false;
      const text = `${SERVICE_MARK} ${notice}`;
      state.typedNotices.push(text);
      void typeIn(text, null);
      return true;
    },
    busy: () =>
      state.turn !== null ||
      state.summarizing.size > 0 ||
      state.typedVoice.length > 0 ||
      state.typedNotices.length > 0,
  };
}
