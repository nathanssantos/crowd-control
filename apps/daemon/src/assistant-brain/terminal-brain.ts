import { closeSync, existsSync, openSync, readSync, statSync } from 'node:fs';
import type { SummarizeAnswer } from '@crowd-control/assistant-brain';
import type {
  Brain,
  BrainDraft,
  BrainEvent,
  BrainTurn,
  PlaceOutcome,
} from '@crowd-control/assistant-runtime';
import type { SpeechLanguage } from '@crowd-control/assistant-gate';
import type { AssistantCommand, ProposalItem, UserUtterance } from '@crowd-control/protocol';
import { type ClaudePresence, runsNoTurn } from '../observation/claude-presence.ts';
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
export const NOT_TAKEN = 'A fala ficou na fila da conversa e não foi respondida.';
export const NOT_SEEN = 'A fala foi digitada, mas a conversa não a recebeu como pedido.';
export const SERVICE_MARK = '[Aviso do serviço]';
export const NO_ANSWER_TEXT = 'Não achei o texto da resposta. Ela está no terminal da conversa.';
export const STOP_TEXT_WAIT_MS = 2000;
export const QUEUED_TAKE_WAIT_MS = 5000;
export const PROMPT_SEEN_WAIT_MS = 15_000;
export const IDLE_WITHOUT_STOP_WAIT_MS = 2000;
const PASTE_MARK = /<\/?pasted_content(?:\s[^>]*)?>/gu;
const SENTENCES_PER_BLOCK = 2;
const POLL_MS = 100;
const ENGINE_MESSAGE = '<';
const PERSON_SOURCE = 'user';
const PERSON_ORIGIN = 'human';
const QUEUED_COMMAND = 'queued_command';
const QUEUE_OPERATION = 'queue-operation';
const TAKEN_BACK_INTO_THE_INPUT = 'popAll';
const LOOP_TICK_MARK = '⏳';
const DEFAULT_TURN_ID_PREFIX = 'terminal';
const READ_CHUNK_BYTES = 64 * 1024; // 64 KB
const TAKES_REMEMBERED = 20;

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

function withoutPasteMarks(text: string): string {
  return text.replace(PASTE_MARK, '');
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
  presence?: () => ClaudePresence | null;
  now?: () => number;
}

export interface TerminalBrain extends Brain {
  canPlace: () => boolean;
  place: (draft: BrainDraft) => Promise<PlaceOutcome>;
  prompted: (prompt: TerminalPrompt) => Promise<string | null>;
  stopped: (stop: TerminalStop) => void;
  closed: () => void;
  serviceTurn: (notice: string) => boolean;
  busy: () => boolean;
}

type Origin = 'voice' | 'typed' | 'service';

interface PersonRequest {
  id: string;
  origin: Origin;
  prompt: string;
}

interface OpenTurn {
  id: string;
  origin: Origin;
  silent: boolean;
  prompt: string;
  text: string;
  spokenLength: number;
  heldBefore: ReadonlySet<string>;
  taken: string[];
  lastText: string | null;
  finalText: string | null;
  loopBookkeeping: boolean;
  ended: boolean;
  interrupted: boolean;
  openedAt: number;
  stopSeen: boolean;
}

type TranscriptEntry =
  | { kind: 'text'; text: string; endsTurn: boolean }
  | { kind: 'prompt'; text: string }
  | { kind: 'absorbed'; text: string }
  | { kind: 'takenBack'; text: string }
  | { kind: 'ended' }
  | { kind: 'interrupted' };

type TakeKind = 'prompt' | 'absorbed';

interface TranscriptLine {
  type?: unknown;
  isSidechain?: unknown;
  isMeta?: unknown;
  isCompactSummary?: unknown;
  uuid?: unknown;
  message?: { content?: unknown; model?: unknown; stop_reason?: unknown };
  attachment?: { type?: unknown; prompt?: unknown; origin?: { kind?: unknown } | null };
  operation?: unknown;
  content?: unknown;
}

const STILL_WORKING = 'tool_use';
const NO_MODEL_ANSWERED = '<synthetic>';
const INTERRUPTED_BY_THE_PERSON = '[Request interrupted by user';

function parsedLine(line: string): TranscriptLine | null {
  try {
    const entry = JSON.parse(line) as unknown;
    return typeof entry === 'object' && entry !== null ? entry : null;
  } catch {
    return null;
  }
}

function textsOf(content: unknown): string[] {
  if (typeof content === 'string') return [content];
  if (!Array.isArray(content)) return [];
  return content.flatMap((block: unknown) => {
    const typed = block as { type?: unknown; text?: unknown };
    return typed.type === 'text' && typeof typed.text === 'string' ? [typed.text] : [];
  });
}

function onTheMainThread(entry: TranscriptLine, type: string): boolean {
  return entry.type === type && entry.isSidechain !== true;
}

function interruptIn(entry: TranscriptLine): boolean {
  if (!onTheMainThread(entry, 'user')) return false;
  return textsOf(entry.message?.content).some((text) =>
    text.trimStart().startsWith(INTERRUPTED_BY_THE_PERSON),
  );
}

function holdsAToolResult(content: unknown): boolean {
  return (
    Array.isArray(content) &&
    content.some((block: unknown) => (block as { type?: unknown }).type === 'tool_result')
  );
}

function promptIn(entry: TranscriptLine): string | null {
  if (!onTheMainThread(entry, 'user') || entry.isMeta === true) return null;
  if (entry.isCompactSummary === true || holdsAToolResult(entry.message?.content)) return null;
  const text = withoutPasteMarks(textsOf(entry.message?.content).join('\n'));
  return text.trim() === '' || interruptIn(entry) ? null : text;
}

function personPromptAbsorbedIn(entry: TranscriptLine): string | null {
  if (!onTheMainThread(entry, 'attachment')) return null;
  const { attachment } = entry;
  if (attachment?.type !== QUEUED_COMMAND || typeof attachment.prompt !== 'string') return null;
  return attachment.origin?.kind === PERSON_ORIGIN ? withoutPasteMarks(attachment.prompt) : null;
}

function takenBackIn(entry: TranscriptLine): string | null {
  if (entry.type !== QUEUE_OPERATION || entry.operation !== TAKEN_BACK_INTO_THE_INPUT) return null;
  return typeof entry.content === 'string' ? withoutPasteMarks(entry.content) : null;
}

function turnEndIn(entry: TranscriptLine): boolean {
  if (!onTheMainThread(entry, 'assistant')) return false;
  const reason = entry.message?.stop_reason;
  return typeof reason === 'string' && reason !== STILL_WORKING;
}

function modelIn(entry: TranscriptLine): string | null {
  if (!onTheMainThread(entry, 'assistant')) return null;
  const model = entry.message?.model;
  return typeof model === 'string' && model !== '' && model !== NO_MODEL_ANSWERED ? model : null;
}

export function mainThreadModel(line: string): string | null {
  const entry = parsedLine(line);
  return entry === null ? null : modelIn(entry);
}

function textBlocksIn(entry: TranscriptLine, line: string): { key: string; text: string }[] {
  if (!onTheMainThread(entry, 'assistant')) return [];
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

export function mainThreadTexts(line: string): { key: string; text: string }[] {
  const entry = parsedLine(line);
  return entry === null ? [] : textBlocksIn(entry, line);
}

function takesIn(entry: TranscriptLine): TranscriptEntry[] {
  if (interruptIn(entry)) return [{ kind: 'interrupted' }];
  const prompt = promptIn(entry);
  if (prompt !== null) return [{ kind: 'prompt', text: prompt }];
  const absorbed = personPromptAbsorbedIn(entry);
  if (absorbed !== null) return [{ kind: 'absorbed', text: absorbed }];
  const takenBack = takenBackIn(entry);
  return takenBack === null ? [] : [{ kind: 'takenBack', text: takenBack }];
}

class TranscriptFollower {
  private offset: number;
  private partial = '';
  private readonly seen = new Set<string>();
  private model: string | null = null;

  get lastModel(): string | null {
    return this.model;
  }

  constructor(readonly path: string) {
    this.offset = existsSync(path) ? statSync(path).size : 0;
  }

  read(): TranscriptEntry[] {
    return this.newLines().flatMap((line) => this.entriesOf(line));
  }

  private entriesOf(line: string): TranscriptEntry[] {
    const entry = parsedLine(line);
    if (entry === null) return [];
    this.model = modelIn(entry) ?? this.model;
    const endsTurn = turnEndIn(entry);
    const texts = textBlocksIn(entry, line)
      .filter((block) => !this.seen.has(block.key))
      .map((block): TranscriptEntry => {
        this.seen.add(block.key);
        return { kind: 'text', text: block.text, endsTurn };
      });
    return [...takesIn(entry), ...texts, ...(endsTurn ? [{ kind: 'ended' as const }] : [])];
  }

  private newLines(): string[] {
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
    return lines;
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
  typedFor: number | null;
}

interface TerminalState {
  turn: OpenTurn | null;
  follower: TranscriptFollower | null;
  reading: boolean;
  polling: boolean;
  stopPolling: () => void;
  finishingWaited: number | null;
  waiting: PersonRequest[];
  takeWaited: number;
  takesSeen: { kind: TakeKind; text: string }[];
  stopOwed: string | null;
  lastContext: string | null;
  typedTurns: number;
  reportedModel: string | null;
  typedVoice: TypedVoice[];
  typedNotices: string[];
  summarizing: Set<string>;
  heldEvents: BrainEvent[];
  scheduledPrompts: string[];
}

interface TerminalParts {
  options: TerminalBrainOptions;
  state: TerminalState;
  listeners: Set<(event: BrainEvent) => void>;
  emit: (event: BrainEvent) => void;
  releaseHeldEvents: () => void;
  mask: (text: string) => string;
  language: () => SpeechLanguage;
  now: () => number;
}

interface TurnSpeech {
  speak: (open: OpenTurn, text: string) => void;
  take: (open: OpenTurn, block: string) => void;
  answered: (open: OpenTurn) => boolean;
  readNew: () => void;
  fail: (turnId: string, reason: string) => void;
  finish: () => void;
  finishWhenTheTextLands: () => void;
  endWithoutSpeaking: (open: OpenTurn) => void;
  cutShort: (open: OpenTurn) => void;
  withdraw: (turnId: string) => void;
  follow: () => void;
  quietIfIdle: () => void;
}

function initialState(): TerminalState {
  return {
    turn: null,
    follower: null,
    reading: false,
    polling: false,
    stopPolling: () => undefined,
    finishingWaited: null,
    waiting: [],
    takeWaited: 0,
    takesSeen: [],
    stopOwed: null,
    lastContext: null,
    typedTurns: 0,
    reportedModel: null,
    typedVoice: [],
    typedNotices: [],
    summarizing: new Set(),
    heldEvents: [],
    scheduledPrompts: [],
  };
}

function blockedBySummary(state: TerminalState, event: BrainEvent): boolean {
  const [speakingFirst] = state.summarizing;
  if (speakingFirst !== undefined && event.turnId !== speakingFirst) return true;
  return state.heldEvents.length > 0 && speakingFirst === undefined;
}

function createTerminalParts(options: TerminalBrainOptions): TerminalParts {
  const listeners = new Set<(event: BrainEvent) => void>();
  const state = initialState();
  const deliver = (event: BrainEvent) => {
    for (const listener of listeners) listener(event);
  };
  return {
    options,
    state,
    listeners,
    emit: (event) => {
      if (blockedBySummary(state, event)) state.heldEvents.push(event);
      else deliver(event);
    },
    releaseHeldEvents: () => {
      while (state.heldEvents.length > 0) {
        const [next] = state.heldEvents;
        const [speakingFirst] = state.summarizing;
        if (next === undefined || (speakingFirst !== undefined && next.turnId !== speakingFirst))
          return;
        state.heldEvents.shift();
        deliver(next);
      }
    },
    mask: options.mask ?? ((text: string) => text),
    language: options.language ?? ((): SpeechLanguage => 'pt-BR'),
    now: options.now ?? Date.now,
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

function silencedAsBookkeeping(open: OpenTurn, final: string | null): boolean {
  if (open.origin === 'voice') return false;
  return open.loopBookkeeping || (final !== null && startsAsLoopBookkeeping(final));
}

function createTaking(parts: TerminalParts, opening: (open: OpenTurn, block: string) => void) {
  const finalAnswerOnly = parts.options.speech === 'final_answer';
  return (open: OpenTurn, block: string) => {
    open.lastText = block;
    if (open.silent) return;
    const first = open.taken.length === 0 && open.finalText === null;
    if (!finalAnswerOnly && first && open.origin !== 'voice' && startsAsLoopBookkeeping(block)) {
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
}

function noAnswerWarning(state: TerminalState, open: OpenTurn): string {
  const cause =
    state.follower === null
      ? 'the hook gave no transcript path'
      : 'the transcript and the stop hook had no text';
  return `the turn ${open.id} ended with no answer text: ${cause}`;
}

type Speak = (open: OpenTurn, text: string) => void;

function createClosing(
  parts: TerminalParts,
  { speak, fail }: { speak: Speak; fail: (turnId: string, reason: string) => void },
) {
  const { options, state, emit, language } = parts;
  return (open: OpenTurn) => {
    const proposed = options.gate
      .items()
      .filter((item) => item.state === 'proposed' && !open.heldBefore.has(item.id));
    for (const item of proposed) speak(open, heldSentence(item.spoken, language()));
    if (open.spokenLength === 0) {
      options.warn?.(noAnswerWarning(state, open));
      fail(open.id, NO_ANSWER_TEXT);
      return;
    }
    if (state.turn === open) state.turn = null;
    emit({ kind: 'done', turnId: open.id, waitsForYou: options.waitsForYou() });
  };
}

function createFinalAnswer(
  parts: TerminalParts,
  {
    speakPart,
    close,
  }: { speakPart: (open: OpenTurn, part: SpokenPart) => void; close: (open: OpenTurn) => void },
) {
  const { options, state, mask, language, releaseHeldEvents } = parts;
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
      if (!state.summarizing.has(open.id)) return;
      speakPart(open, part);
      close(open);
      state.summarizing.delete(open.id);
      releaseHeldEvents();
    });
  };
}

function createPolling(parts: TerminalParts) {
  const { options, state } = parts;
  const every = options.every ?? interval;
  return {
    start: (tick: () => void) => {
      if (state.polling) return;
      state.polling = true;
      state.stopPolling = every(POLL_MS, tick);
    },
    stop: () => {
      if (!state.polling) return;
      state.polling = false;
      state.stopPolling();
      state.stopPolling = () => undefined;
    },
  };
}

function idle(state: TerminalState): boolean {
  return (
    state.turn === null &&
    state.waiting.length === 0 &&
    state.finishingWaited === null &&
    state.typedVoice.every((each) => each.typedFor === null)
  );
}

function failTheNeverSeen(
  state: TerminalState,
  fail: (turnId: string, reason: string) => void,
): void {
  for (const typed of state.typedVoice) {
    if (typed.typedFor !== null) typed.typedFor += POLL_MS;
  }
  const neverSeen = state.typedVoice.filter(
    (each) => each.typedFor !== null && each.typedFor >= PROMPT_SEEN_WAIT_MS,
  );
  state.typedVoice = state.typedVoice.filter((each) => !neverSeen.includes(each));
  for (const typed of neverSeen) fail(typed.turnId, NOT_SEEN);
}

function turnRunning(state: TerminalState): boolean {
  return state.turn !== null && !state.turn.ended;
}

interface Reading {
  read: () => void;
}

function createEnding({ state, emit, mask }: TerminalParts, quietIfIdle: () => void) {
  return {
    fail: (turnId: string, reason: string) => {
      if (state.turn?.id === turnId) state.turn = null;
      quietIfIdle();
      emit({ kind: 'failed', turnId, reason: mask(reason) });
    },
    endWithoutSpeaking: (open: OpenTurn) => {
      if (state.turn === open) state.turn = null;
      quietIfIdle();
      if (!open.silent) emit({ kind: 'done', turnId: open.id, waitsForYou: false });
    },
    cutShort: (open: OpenTurn) => {
      if (state.turn === open) state.turn = null;
      quietIfIdle();
      if (!open.silent) emit({ kind: 'done', turnId: open.id, waitsForYou: false, cut: true });
    },
    withdraw: (turnId: string) => {
      quietIfIdle();
      emit({ kind: 'done', turnId, waitsForYou: false, cut: true });
    },
  };
}

function createFinishing(
  parts: TerminalParts,
  steps: {
    reading: Reading;
    endWithoutSpeaking: (open: OpenTurn) => void;
    fail: (turnId: string, reason: string) => void;
    quietIfIdle: () => void;
  },
) {
  const { state } = parts;
  const { speak, opening, speakPart } = createSpeaking(parts);
  const close = createClosing(parts, { speak, fail: steps.fail });
  const speakTheFinalAnswer = createFinalAnswer(parts, { speakPart, close });
  const finish = () => {
    const open = state.turn;
    if (open === null) return;
    state.finishingWaited = null;
    steps.reading.read();
    if (state.turn !== open) return;
    const final = open.finalText;
    open.finalText = null;
    if (open.silent || silencedAsBookkeeping(open, final)) steps.endWithoutSpeaking(open);
    else if (final === null) close(open);
    else speakTheFinalAnswer(open, final);
    steps.quietIfIdle();
  };
  return { speak, take: createTaking(parts, opening), finish };
}

function createTurnSpeech(parts: TerminalParts): { speech: TurnSpeech; reading: Reading } {
  const { state } = parts;
  const polling = createPolling(parts);
  const reading: Reading = { read: () => undefined };
  const quietIfIdle = () => {
    if (idle(state)) polling.stop();
  };
  const { fail, endWithoutSpeaking, cutShort, withdraw } = createEnding(parts, quietIfIdle);
  const { speak, take, finish } = createFinishing(parts, {
    reading,
    endWithoutSpeaking,
    fail,
    quietIfIdle,
  });
  const tick = createTick(parts, {
    read: () => {
      reading.read();
    },
    finish,
    fail,
    quietIfIdle,
    endWhenIdle: () => {
      endWhenClaudeCodeWentIdle(parts, speech);
    },
  });
  const follow = () => {
    polling.start(tick);
  };
  const speech: TurnSpeech = {
    speak,
    take,
    answered: (open) => open.spokenLength > 0 || open.finalText !== null || open.loopBookkeeping,
    readNew: () => {
      reading.read();
    },
    fail,
    finish,
    finishWhenTheTextLands: () => {
      state.finishingWaited = 0;
      follow();
    },
    endWithoutSpeaking,
    cutShort,
    withdraw,
    follow,
    quietIfIdle,
  };
  return { speech, reading };
}

function createTick(
  { state }: TerminalParts,
  steps: {
    read: () => void;
    finish: () => void;
    fail: (turnId: string, reason: string) => void;
    quietIfIdle: () => void;
    endWhenIdle: () => void;
  },
) {
  return () => {
    steps.read();
    steps.endWhenIdle();
    if (state.finishingWaited !== null) {
      state.finishingWaited += POLL_MS;
      if (state.turn?.ended === true || state.finishingWaited >= STOP_TEXT_WAIT_MS) steps.finish();
    }
    const waitsWithNothingRunning = state.waiting.length > 0 && !turnRunning(state);
    state.takeWaited = waitsWithNothingRunning ? state.takeWaited + POLL_MS : 0;
    if (state.takeWaited >= QUEUED_TAKE_WAIT_MS) {
      state.takeWaited = 0;
      for (const never of state.waiting.splice(0)) steps.fail(never.id, NOT_TAKEN);
    }
    failTheNeverSeen(state, steps.fail);
    steps.quietIfIdle();
  };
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
  { target, text, submit = true }: { target: TypingTarget | null; text: string; submit?: boolean },
) {
  if (target === null) return Promise.resolve({ outcome: 'failed' as const, message: NOT_TYPED });
  if (target.kind === 'unreachable') {
    return Promise.resolve({ outcome: 'failed' as const, message: target.message });
  }
  const leftInTheBox = submit ? {} : { submit: false };
  return target.kind === 'terminal'
    ? commands.run({
        kind: 'type_into_terminal',
        terminalId: target.terminalId,
        text,
        ...leftInTheBox,
      })
    : commands.run({
        kind: 'type_into_session',
        sessionId: target.sessionId,
        text,
        ...leftInTheBox,
      });
}

function reachable(target: TypingTarget | null): boolean {
  return target !== null && target.kind !== 'unreachable';
}

async function placedInto(
  commands: CommandChannel,
  { target, text }: { target: TypingTarget | null; text: string },
): Promise<PlaceOutcome> {
  const result = await typedInto(commands, { target, text, submit: false });
  return result.outcome === 'done' ? 'placed' : 'failed';
}

function createTyping({ options, state }: TerminalParts, speech: TurnSpeech) {
  return async (text: string, turnId: string | null) => {
    const result = await typedInto(options.commands, { target: options.target(), text });
    const typed = state.typedVoice.find((each) => each.turnId === turnId);
    if (result.outcome === 'done' && typed !== undefined) {
      typed.typedFor = 0;
      speech.follow();
    }
    if (result.outcome !== 'done' && turnId !== null) {
      state.typedVoice = state.typedVoice.filter((each) => each.turnId !== turnId);
      state.waiting = state.waiting.filter((each) => each.id !== turnId);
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

function requestOf(
  { state, turnIdPrefix }: { state: TerminalState; turnIdPrefix: string },
  prompt: string,
): PersonRequest {
  const voice = state.typedVoice.findIndex((each) => sameWords(each.text, prompt));
  if (voice >= 0) {
    const [found] = state.typedVoice.splice(voice, 1);
    return { id: found?.turnId ?? '', origin: 'voice', prompt };
  }
  const notice = state.typedNotices.findIndex((each) => sameWords(each, prompt));
  state.typedTurns += 1;
  if (notice >= 0) {
    state.typedNotices.splice(notice, 1);
    return { id: `${turnIdPrefix}-service-${String(state.typedTurns)}`, origin: 'service', prompt };
  }
  return { id: `${turnIdPrefix}-typed-${String(state.typedTurns)}`, origin: 'typed', prompt };
}

function stillPending(state: TerminalState, prompt: string): boolean {
  if (state.typedVoice.some((each) => sameWords(each.text, prompt))) return false;
  if (state.typedNotices.some((each) => sameWords(each, prompt))) return false;
  if (state.waiting.some((each) => sameWords(each.prompt, prompt))) return true;
  const open = state.turn;
  return open !== null && !open.silent && !open.ended && sameWords(open.prompt, prompt);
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

function newTurn(
  parts: TerminalParts,
  turn: { id: string; origin: Origin; silent: boolean; prompt: string },
): OpenTurn {
  return {
    ...turn,
    text: parts.mask(turn.prompt),
    spokenLength: 0,
    heldBefore: heldIds(parts.options.gate.items()),
    taken: [],
    lastText: null,
    finalText: null,
    loopBookkeeping: false,
    ended: false,
    interrupted: false,
    openedAt: parts.now(),
    stopSeen: false,
  };
}

function startTheGate(options: TerminalBrainOptions, request: PersonRequest): void {
  if (request.origin === 'typed') options.gate.startTurn(null, request.prompt);
  if (request.origin === 'service') options.gate.startTurn(null);
}

interface Requests {
  submitted: (request: PersonRequest) => void;
  scheduled: () => void;
  fromTheEngine: () => void;
  promptWritten: (text: string) => void;
  absorbedWritten: (text: string) => void;
  takenBackWritten: (text: string) => void;
}

function createRequests(parts: TerminalParts, speech: TurnSpeech): Requests {
  const { options, state, emit } = parts;
  const open = (request: PersonRequest) => {
    startTheGate(options, request);
    state.turn = newTurn(parts, { ...request, silent: false });
    emit({ kind: 'started', turnId: request.id, text: state.turn.text, source: request.origin });
    speech.follow();
  };
  const openSilent = () => {
    state.turn = newTurn(parts, { id: '', origin: 'typed', silent: true, prompt: '' });
    speech.follow();
  };
  const finishWithoutItsStop = () => {
    const ending = state.turn;
    if (ending === null) return;
    const owed = ending.lastText ?? ending.finalText ?? '';
    speech.finish();
    state.stopOwed = owed;
  };
  const absorb = (request: PersonRequest) => {
    const running = state.turn;
    if (running === null) {
      open(request);
      return;
    }
    if (!running.silent) emit({ kind: 'done', turnId: running.id, waitsForYou: false });
    startTheGate(options, request);
    Object.assign(running, {
      id: request.id,
      origin: request.origin,
      silent: false,
      prompt: request.prompt,
      text: parts.mask(request.prompt),
      spokenLength: 0,
      loopBookkeeping: false,
    });
    emit({ kind: 'started', turnId: request.id, text: running.text, source: request.origin });
  };
  const startsTheNextTurn = (request: PersonRequest) => {
    finishWithoutItsStop();
    open(request);
  };
  return createRequestFlow(
    { state, speech },
    { open, openSilent, absorb, startsTheNextTurn, finishWithoutItsStop },
  );
}

function rememberTake(state: TerminalState, take: { kind: TakeKind; text: string }): void {
  if (take.kind === 'prompt') state.takesSeen = [];
  state.takesSeen.push(take);
  if (state.takesSeen.length > TAKES_REMEMBERED) state.takesSeen.shift();
}

function takeSeen(state: TerminalState, prompt: string): TakeKind | null {
  const index = state.takesSeen.findIndex((each) => sameWords(each.text, prompt));
  if (index < 0) return null;
  const [found] = state.takesSeen.splice(index, 1);
  return found?.kind ?? null;
}

function takeWaiting(state: TerminalState, text: string): PersonRequest | null {
  const index = state.waiting.findIndex((each) => sameWords(each.prompt, text));
  if (index < 0) return null;
  const [found] = state.waiting.splice(index, 1);
  return found ?? null;
}

function createRequestFlow(
  { state, speech }: { state: TerminalState; speech: TurnSpeech },
  moves: {
    open: (request: PersonRequest) => void;
    openSilent: () => void;
    absorb: (request: PersonRequest) => void;
    startsTheNextTurn: (request: PersonRequest) => void;
    finishWithoutItsStop: () => void;
  },
): Requests {
  return {
    submitted: (request) => {
      if (state.follower === null || !turnRunning(state)) {
        moves.startsTheNextTurn(request);
        return;
      }
      const seen = takeSeen(state, request.prompt);
      if (seen === 'absorbed') moves.absorb(request);
      else if (seen === 'prompt') moves.startsTheNextTurn(request);
      else state.waiting.push(request);
      speech.follow();
    },
    scheduled: () => {
      moves.finishWithoutItsStop();
      moves.openSilent();
    },
    fromTheEngine: () => {
      if (state.turn === null) moves.openSilent();
    },
    promptWritten: (text) => {
      const request = takeWaiting(state, text);
      if (request !== null) {
        moves.startsTheNextTurn(request);
        return;
      }
      rememberTake(state, { kind: 'prompt', text });
      if (state.turn?.ended === true) moves.finishWithoutItsStop();
    },
    absorbedWritten: (text) => {
      const request = takeWaiting(state, text);
      if (request === null) rememberTake(state, { kind: 'absorbed', text });
      else moves.absorb(request);
    },
    takenBackWritten: (text) => {
      const request = takeWaiting(state, text);
      if (request !== null) speech.withdraw(request.id);
    },
  };
}

function createReader(
  parts: TerminalParts,
  { speech, requests }: { speech: TurnSpeech; requests: Requests },
) {
  const { options, state } = parts;
  const finalAnswerOnly = options.speech === 'final_answer';
  const apply = (entry: TranscriptEntry) => {
    const open = state.turn;
    if (entry.kind === 'prompt') requests.promptWritten(entry.text);
    else if (entry.kind === 'absorbed') requests.absorbedWritten(entry.text);
    else if (entry.kind === 'takenBack') requests.takenBackWritten(entry.text);
    else if (open === null) return;
    else if (entry.kind === 'ended') open.ended = true;
    else if (entry.kind === 'interrupted') open.interrupted = true;
    else if (!finalAnswerOnly || entry.endsTurn) speech.take(open, entry.text);
  };
  return () => {
    const { follower } = state;
    if (follower === null || state.reading) return;
    state.reading = true;
    try {
      for (const entry of follower.read()) apply(entry);
    } finally {
      state.reading = false;
    }
    const model = follower.lastModel;
    if (model !== null && model !== state.reportedModel) {
      state.reportedModel = model;
      options.seen?.({ model });
    }
    if (state.turn?.interrupted === true) speech.cutShort(state.turn);
  };
}

function idleWithoutAStop(parts: TerminalParts, open: OpenTurn): boolean {
  const presence = parts.options.presence?.() ?? null;
  if (presence === null || open.stopSeen || !runsNoTurn(presence)) return false;
  if (presence.changedAt < open.openedAt) return false;
  return parts.now() - presence.changedAt >= IDLE_WITHOUT_STOP_WAIT_MS;
}

function endWhenClaudeCodeWentIdle(parts: TerminalParts, speech: TurnSpeech): void {
  const open = parts.state.turn;
  if (open === null || !idleWithoutAStop(parts, open)) return;
  if (open.ended) speech.finish();
  else speech.cutShort(open);
}

function useTranscript(state: TerminalState, path: string | null): void {
  if (path === null || state.follower?.path === path) return;
  state.follower = new TranscriptFollower(path);
}

function createPrompted(
  parts: TerminalParts,
  { speech, requests }: { speech: TurnSpeech; requests: Requests },
): TerminalBrain['prompted'] {
  const { options, state } = parts;
  const turnIdPrefix = options.turnIdPrefix ?? DEFAULT_TURN_ID_PREFIX;
  return async ({ prompt: submitted, transcriptPath, source, ...reported }) => {
    const prompt = withoutPasteMarks(submitted);
    reportSeen(options, reported);
    useTranscript(state, transcriptPath);
    speech.readNew();
    if (state.scheduledPrompts.some((scheduled) => sameWords(scheduled, prompt))) {
      requests.scheduled();
      return null;
    }
    if (!typedByThePerson({ prompt, source })) {
      requests.fromTheEngine();
      return null;
    }
    if (stillPending(state, prompt)) return null;
    const request = requestOf({ state, turnIdPrefix }, prompt);
    const utterance = request.origin === 'voice' ? options.utteranceFor(prompt) : null;
    requests.submitted(request);
    return extraContext(parts, { utterance, words: request.origin === 'service' ? null : prompt });
  };
}

function lateStopOfTheTurnBefore(state: TerminalState, lastMessage: string): boolean {
  const owed = state.stopOwed;
  state.stopOwed = null;
  return owed !== null && (lastMessage === '' || sameWords(lastMessage, owed));
}

function createStopped(
  { options, state }: TerminalParts,
  speech: TurnSpeech,
): TerminalBrain['stopped'] {
  return (stop) => {
    reportSeen(options, stop);
    state.scheduledPrompts = stop.scheduledPrompts ?? state.scheduledPrompts;
    useTranscript(state, stop.transcriptPath);
    speech.readNew();
    const open = state.turn;
    const lastMessage = stop.lastMessage?.trim() ?? '';
    const late = lateStopOfTheTurnBefore(state, lastMessage);
    if (open === null) return;
    if (!late) open.stopSeen = true;
    if (late) {
      if (open.ended) speech.finish();
      return;
    }
    if (open.silent) {
      speech.endWithoutSpeaking(open);
      return;
    }
    if (lastMessage !== '') speech.take(open, lastMessage);
    if (!speech.answered(open) && stop.backgroundWork === true) return;
    if (lastMessage !== '' || open.ended) {
      speech.finish();
      return;
    }
    speech.finishWhenTheTextLands();
  };
}

function interruptTarget(target: TypingTarget | null): AssistantCommand | null {
  if (target === null || target.kind === 'unreachable') return null;
  return target.kind === 'terminal'
    ? { kind: 'interrupt_terminal', terminalId: target.terminalId }
    : { kind: 'interrupt_session', sessionId: target.sessionId };
}

function createInterrupt(parts: TerminalParts, speech: TurnSpeech): TerminalBrain['interrupt'] {
  const { options, state } = parts;
  return (turnId) => {
    if (state.summarizing.delete(turnId)) parts.releaseHeldEvents();
    const command = interruptTarget(options.target());
    const open = state.turn;
    if (open?.id !== turnId || command === null) return;
    void options.commands.run(command).then((result) => {
      if (result.outcome === 'done' && state.turn === open) speech.endWithoutSpeaking(open);
    });
  };
}

function closeEverything({ state }: TerminalParts, speech: TurnSpeech): void {
  for (const waiting of state.typedVoice.splice(0)) speech.fail(waiting.turnId, TERMINAL_CLOSED);
  for (const waiting of state.waiting.splice(0)) speech.fail(waiting.id, TERMINAL_CLOSED);
  state.typedNotices.splice(0);
  const open = state.turn;
  if (open?.silent === true) speech.endWithoutSpeaking(open);
  else if (open !== null) speech.fail(open.id, TERMINAL_CLOSED);
  state.lastContext = null;
}

export function createTerminalBrain(options: TerminalBrainOptions): TerminalBrain {
  const parts = createTerminalParts(options);
  const { state } = parts;
  const { speech, reading } = createTurnSpeech(parts);
  const requests = createRequests(parts, speech);
  reading.read = createReader(parts, { speech, requests });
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
      state.typedVoice.push({ turnId: brainTurn.turnId, text: brainTurn.text, typedFor: null });
      void typeIn(brainTurn.text, brainTurn.turnId);
    },
    interrupt: createInterrupt(parts, speech),
    canPlace: () => reachable(options.target()),
    place: (draft) => placedInto(options.commands, { target: options.target(), text: draft.text }),
    prompted: createPrompted(parts, { speech, requests }),
    stopped: createStopped(parts, speech),
    closed: () => {
      closeEverything(parts, speech);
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
      (state.turn !== null && !state.turn.silent) ||
      state.summarizing.size > 0 ||
      state.waiting.length > 0 ||
      state.typedVoice.length > 0 ||
      state.typedNotices.length > 0,
  };
}
