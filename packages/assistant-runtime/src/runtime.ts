import {
  type AssistantCaption,
  type AssistantSettings,
  type AssistantSettingsPatch,
  type AssistantStatus,
  NO_WINDOW,
  type PendingRequest,
  type PendingRequestAction,
  type ProjectConversation,
  type SoundLevels,
  ROOT_ASSISTANT_ID,
  speaksAloud,
  type TalkAction,
  type UnavailableReason,
  type VoiceProblem,
  wakePhrasesOf,
} from '@crowd-control/protocol';
import { withinListeningHours } from './hours.ts';
import { dropsPendingRequest, type Interruption, interruptionOf } from './phrases.ts';
import type {
  Brain,
  MicrophoneUtterance,
  BrainEvent,
  PersonaForTurn,
  RuntimeClock,
  VoiceCommand,
  VoiceEvent,
  VoicePipeline,
} from './ports.ts';

const MS_PER_SECOND = 1000;
const PENDING_WINDOW_MARGIN_SECONDS = 1;
const TURN_LISTENING_REFRESHES_PER_WINDOW = 2;
export const HEALTH_SETTLE_MS = 1000;
export const REQUEST_TEXT_WAIT_MS = 1000 * 15; // 15 s
export const TAP_MS = 350;
export const LISTEN_TIMEOUT_MS = 1000 * 8; // 8 s
export const TRANSCRIPTION_GRACE_MS = 1000 * 5; // 5 s
export const NOISE_GRACE_MS = 800;
export const HEARD_NOTHING_MS = 2500;
export const CONTINUE_WINDOW_MS = 1000 * 4; // 4 s
export const QUICK_ANSWER_END_OF_SPEECH_MS = 400;
export const HOURS_CHECK_MS = 1000 * 60; // 1 min
export const HANG_UP_AUDIO_SLACK_MS = 1000;
const VOLUME_STEP = 0.2;
const HOLD_OVER_SPEECH = 'hold_over_speech';
const HELD_TRANSCRIPT = 'held_transcript';
const VOLUME_STEPS = 100;

export type TalkOutcome = 'accepted' | 'unavailable' | 'handed_over';
export type AnnounceOutcome = 'spoken' | 'voice_off' | 'unavailable';

export interface DictationTarget {
  sessionId: string;
  glossary: string[];
}

export interface DictationHeard {
  sessionId: string;
  utteranceId: string;
  text: string;
}

interface Dictation extends DictationTarget {
  mode: 'hold' | 'tap';
  pressedAt: number;
}

type Phase = 'idle' | 'listening' | 'thinking' | 'speaking' | 'waiting';
type Talk = AssistantStatus['talk'];
type Conversation = AssistantStatus['conversation'];
type SpeechStarted = Extract<VoiceEvent, { kind: 'speech_started' }>;

interface Piece {
  speechId: string;
  length: number;
}

interface Turn {
  id: string;
  caption: AssistantCaption;
  published: string;
  pending: Piece[];
  done: boolean;
  waitsForYou: boolean;
  listensAfter: boolean;
  acted: boolean;
  held: string;
  notice: boolean;
}

interface QueuedRequest {
  id: string;
  text: string;
  at: string;
}

interface TypedAhead extends QueuedRequest {
  turnId: string;
}

interface Continuable {
  turnId: string;
  text: string;
  captionId: string;
  at: string;
  endedAt: number;
}

export interface AssistantRuntimeOptions {
  assistantId?: string;
  voice: VoicePipeline | null;
  brain: Brain | null;
  settings: () => AssistantSettings;
  persona: () => PersonaForTurn;
  clock: RuntimeClock;
  newId: () => string;
  onStatus: (status: AssistantStatus) => void;
  onCaption: (caption: AssistantCaption) => void;
  onLevels: (levels: SoundLevels) => void;
  changeSettings: (patch: AssistantSettingsPatch) => void;
  onDictation: (heard: DictationHeard) => void;
  takeUtterance?: (utterance: MicrophoneUtterance) => boolean;
  ownsMicrophone?: boolean;
}

export interface MicrophoneHandOver {
  inCall: boolean;
}

export interface AssistantRuntime {
  start: () => void;
  talk: (action: TalkAction) => TalkOutcome;
  dictate: (action: TalkAction, target: DictationTarget) => TalkOutcome;
  setMuted: (muted: boolean) => void;
  setHandedOver: (terminalId: string | null) => void;
  setTerminalPermissionMode: (mode: string | null) => void;
  setProjectConversation: (conversation: ProjectConversation | null) => void;
  holdRequest: (text: string) => void;
  settlePendingRequest: (action: PendingRequestAction) => boolean;
  setWindow: (window: AssistantStatus['window']) => void;
  setVoiceProblem: (problem: VoiceProblem | null) => void;
  setConversationTitle: (title: string | null) => void;
  stopSpeaking: () => void;
  interruptRootTurn: () => void;
  yieldMicrophone: () => MicrophoneHandOver;
  takeMicrophone: (handOver: MicrophoneHandOver) => void;
  announce: (text: string, voice?: string) => AnnounceOutcome;
  settingsChanged: () => void;
  status: () => AssistantStatus;
  dispose: () => void;
}

function unavailableReasonOf(
  voice: VoicePipeline | null,
  brain: Brain | null,
): UnavailableReason | null {
  if (voice === null) return 'no_voice_pipeline';
  return brain === null ? 'no_brain' : null;
}

type MicrophoneProblem =
  'microphone_silent' | 'microphone_permission' | 'microphone_permission_pending';
const MICROPHONE_REASONS: ReadonlySet<UnavailableReason> = new Set<MicrophoneProblem>([
  'microphone_silent',
  'microphone_permission',
  'microphone_permission_pending',
]);
const PROBLEM_REASONS = {
  silent: 'microphone_silent',
  permission: 'microphone_permission',
  permission_pending: 'microphone_permission_pending',
  permission_unasked: null,
} as const;

interface Core {
  options: AssistantRuntimeOptions;
  assistantId: string;
  timers: Map<string, () => void>;
  subscriptions: (() => void)[];
  announcements: Set<string>;
  reason: UnavailableReason | null;
  hostProblem: VoiceProblem | null;
  microphoneProblem: MicrophoneProblem | null;
  reportedProblem: MicrophoneProblem | null;
  phase: Phase;
  takenBy: string | null;
  talk: Talk;
  conversation: Conversation;
  conversationTitle: string | null;
  hungUpAt: number | null;
  beforeSpeech: Phase | null;
  continuable: Continuable | null;
  continuing: boolean;
  turnHeldWhileListening: boolean;
  interruptedTurnId: string | null;
  pressedAt: number;
  heldTranscriptsOwed: number;
  ducked: boolean;
  microphoneOpen: boolean;
  lookBeforeListening: AssistantStatus['state'];
  personSpeaking: boolean;
  speechEndedAt: number;
  outsideHours: boolean;
  turn: Turn | null;
  publishedStatus: string;
  wakeSent: string;
  wakeListenerOn: boolean;
  microphoneSent: string;
  volumeSent: number | null;
  dictation: Dictation | null;
  awaitingDictation: string | null;
  handedOverTo: string | null;
  terminalPermissionMode: string | null;
  projectConversation: ProjectConversation | null;
  pendingRequest: PendingRequest | null;
  queued: QueuedRequest[];
  typedAhead: TypedAhead[];
  draftInTheBox: boolean;
  takenAfterTheTurn: TakenAfterTheTurn | null;
  windowState: AssistantStatus['window'];
  noticeWindow: string | null;
  ownsMicrophone: boolean;
}

interface TakenAfterTheTurn {
  turnId: string;
  events: BrainEvent[];
}

type WaitingRequests = Pick<
  Core,
  'pendingRequest' | 'queued' | 'typedAhead' | 'draftInTheBox' | 'takenAfterTheTurn'
>;

function noRequestsWaiting(): WaitingRequests {
  return {
    pendingRequest: null,
    queued: [],
    typedAhead: [],
    draftInTheBox: false,
    takenAfterTheTurn: null,
  };
}

function createCore(options: AssistantRuntimeOptions): Core {
  return {
    options,
    assistantId: options.assistantId ?? ROOT_ASSISTANT_ID,
    timers: new Map(),
    subscriptions: [],
    announcements: new Set(),
    reason: unavailableReasonOf(options.voice, options.brain),
    hostProblem: null,
    microphoneProblem: null,
    reportedProblem: null,
    phase: 'idle',
    takenBy: null,
    talk: 'none',
    conversation: 'asleep',
    conversationTitle: null,
    hungUpAt: null,
    beforeSpeech: null,
    continuable: null,
    continuing: false,
    turnHeldWhileListening: false,
    interruptedTurnId: null,
    pressedAt: 0,
    heldTranscriptsOwed: 0,
    ducked: false,
    microphoneOpen: false,
    lookBeforeListening: 'idle',
    personSpeaking: false,
    speechEndedAt: Number.NEGATIVE_INFINITY,
    outsideHours: false,
    turn: null,
    publishedStatus: '',
    wakeSent: '',
    wakeListenerOn: false,
    microphoneSent: '',
    volumeSent: null,
    dictation: null,
    awaitingDictation: null,
    handedOverTo: null,
    terminalPermissionMode: null,
    projectConversation: null,
    ...noRequestsWaiting(),
    windowState: NO_WINDOW,
    noticeWindow: null,
    ownsMicrophone: options.ownsMicrophone ?? true,
  };
}

function speechBlocked(core: Core): boolean {
  return core.reason !== null && !MICROPHONE_REASONS.has(core.reason);
}

function send(core: Core, command: VoiceCommand): void {
  core.options.voice?.send(command);
}

function speak(core: Core, speech: { speechId: string; text: string; voiceId?: string }): void {
  const current = core.options.settings();
  send(core, {
    kind: 'speak',
    speechId: speech.speechId,
    text: speech.text,
    voice: speech.voiceId ?? current.voice,
    rate: current.speechRate,
  });
}

function cancelTimer(core: Core, name: string): void {
  core.timers.get(name)?.();
  core.timers.delete(name);
}

function arm(core: Core, timer: { name: string; delayMs: number; task: () => void }): void {
  const { name, delayMs, task } = timer;
  cancelTimer(core, name);
  core.timers.set(
    name,
    core.options.clock.after(delayMs, () => {
      core.timers.delete(name);
      task();
      publish(core);
    }),
  );
}

function wakeAllowed(core: Core): boolean {
  return (
    core.ownsMicrophone &&
    core.reason === null &&
    core.options.settings().wakeByVoice &&
    core.takenBy === null &&
    !core.outsideHours
  );
}

function nothingKeepsTheMicrophoneOpen(core: Core): boolean {
  return !core.options.settings().wakeByVoice && core.conversation !== 'open';
}

function syncWake(core: Core): void {
  const enabled = wakeAllowed(core);
  const phrases = wakePhrasesOf(core.options.settings());
  const signature = JSON.stringify([enabled, phrases]);
  if (signature === core.wakeSent) return;
  if (enabled && !core.wakeListenerOn) send(core, { kind: 'ask_microphone' });
  core.wakeListenerOn = enabled;
  core.wakeSent = signature;
  send(core, { kind: 'wake_by_voice', enabled, phrases });
}

function microphoneWanted(core: Core): boolean {
  if (core.reason !== null || !core.ownsMicrophone) return false;
  return (
    core.talk !== 'none' ||
    core.phase === 'listening' ||
    core.dictation !== null ||
    core.conversation === 'open' ||
    wakeAllowed(core)
  );
}

function syncMicrophone(core: Core): void {
  const wanted = microphoneWanted(core);
  const glossary = core.dictation?.glossary ?? [];
  const signature = JSON.stringify(wanted ? glossary : null);
  core.microphoneOpen = wanted;
  if (!wanted) core.personSpeaking = false;
  if (signature === core.microphoneSent) return;
  core.microphoneSent = signature;
  send(core, wanted ? { kind: 'open_microphone', glossary } : { kind: 'close_microphone' });
}

function syncVolume(core: Core): void {
  const { speechVolume } = core.options.settings();
  if (speechVolume === core.volumeSent) return;
  core.volumeSent = speechVolume;
  send(core, { kind: 'volume', volume: speechVolume });
}

function turnRunsHere(core: Core): boolean {
  return turnRunning(core) && core.handedOverTo === null;
}

function rootTurnRunning(core: Core): boolean {
  return core.projectConversation === null && turnRunsHere(core);
}

function transcribingTheHold(core: Core): boolean {
  return core.phase === 'listening' && core.talk === 'none' && awaitsHeldTranscript(core);
}

const WAITS_IN_THE_TERMINAL_OVER: ReadonlySet<AssistantStatus['state']> = new Set([
  'idle',
  'thinking',
]);

function stateOf(core: Core): AssistantStatus['state'] {
  if (core.reason !== null && (speechBlocked(core) || core.phase === 'idle')) return 'unavailable';
  if (transcribingTheHold(core)) return 'thinking';
  const state = core.phase === 'idle' && turnRunsHere(core) ? 'thinking' : core.phase;
  return waitsInItsTerminal(core) && WAITS_IN_THE_TERMINAL_OVER.has(state) ? 'waiting' : state;
}

function captureFlows(core: Core): boolean {
  return core.options.voice?.captureFlowing?.() ?? true;
}

function shownStateOf(core: Core): AssistantStatus['state'] {
  const state = stateOf(core);
  if (state === 'listening' && !captureFlows(core)) return core.lookBeforeListening;
  if (state !== 'listening') core.lookBeforeListening = state;
  return state;
}

function statusOf(core: Core): AssistantStatus {
  const current = core.options.settings();
  const state = stateOf(core);
  return {
    assistantId: core.assistantId,
    conversation: core.conversation,
    conversationTitle: core.conversationTitle,
    model: current.model,
    effort: current.effort,
    state: shownStateOf(core),
    reason: core.reason,
    muted: nothingKeepsTheMicrophoneOpen(core),
    microphoneOpen: core.microphoneOpen,
    hearingWhileThinking: core.personSpeaking && state === 'thinking',
    rootTurnRunning: rootTurnRunning(core),
    microphoneTakenBy: core.takenBy,
    outsideListeningHours: core.outsideHours,
    ducked: core.ducked,
    talk: core.talk,
    dictatingFor: core.dictation?.sessionId ?? null,
    handedOverTo: core.handedOverTo,
    autonomy: current.autonomy,
    terminalPermissionMode: core.terminalPermissionMode,
    projectConversation: core.projectConversation,
    pendingRequest: core.pendingRequest,
    window: core.windowState,
  };
}

function publish(core: Core): void {
  syncWake(core);
  syncMicrophone(core);
  syncVolume(core);
  const current = statusOf(core);
  const signature = JSON.stringify(current);
  if (signature === core.publishedStatus) return;
  core.publishedStatus = signature;
  core.options.onStatus(current);
}

function unduck(core: Core): void {
  cancelTimer(core, 'noise');
  if (!core.ducked) return;
  core.ducked = false;
  send(core, { kind: 'duck', ducked: false });
}

const SHOWN_ONLY_WITH_TEXT: ReadonlySet<AssistantCaption['outcome']> = new Set(['open', 'done']);

function showTurn(core: Core, change: Partial<AssistantCaption>): void {
  const { turn } = core;
  if (turn === null) return;
  turn.caption = { ...turn.caption, ...change };
  if (turn.caption.text === '' && SHOWN_ONLY_WITH_TEXT.has(turn.caption.outcome)) return;
  const signature = JSON.stringify(turn.caption);
  if (signature === turn.published) return;
  turn.published = signature;
  core.options.onCaption(turn.caption);
}

function silenceTurn(core: Core): void {
  unduck(core);
  const heldBack = core.turnHeldWhileListening;
  core.turnHeldWhileListening = false;
  const { turn } = core;
  if (turn === null) return;
  const speaking = turn.pending.length > 0;
  const neverSaid = heldBack && turn.held !== '';
  turn.pending = [];
  turn.held = '';
  if (speaking) send(core, { kind: 'stop_speaking' });
  if (speaking || neverSaid || !turn.done) showTurn(core, { cut: true });
  if (turn.done) core.turn = null;
}

function changeReason(core: Core): boolean {
  const { voice, brain } = core.options;
  const next = unavailableReasonOf(voice, brain) ?? core.hostProblem ?? core.microphoneProblem;
  if (next === core.reason) return false;
  if (next !== null && MICROPHONE_REASONS.has(next)) stopListening(core);
  else if (next !== null) leaveForGood(core);
  core.reason = next;
  return true;
}

function windowSeconds(core: Core): number {
  const current = core.options.settings();
  if (core.pendingRequest === null) return current.conversationIdleSeconds;
  const pendingSeconds = Math.ceil(current.projectRequestDelayMs / MS_PER_SECOND);
  return Math.max(current.conversationIdleSeconds, pendingSeconds + PENDING_WINDOW_MARGIN_SECONDS);
}

function armConversationTimer(core: Core): void {
  arm(core, {
    name: 'conversation',
    delayMs: windowSeconds(core) * MS_PER_SECOND,
    task: () => {
      if (core.timers.has('request_text')) {
        armConversationTimer(core);
        return;
      }
      fallAsleep(core, { tone: true });
    },
  });
}

function armWindow(core: Core): void {
  if (core.conversation !== 'open') return;
  armConversationTimer(core);
  send(core, {
    kind: 'follow_up',
    seconds: windowSeconds(core),
    ...(core.phase === 'waiting' ? { endOfSpeechMs: QUICK_ANSWER_END_OF_SPEECH_MS } : {}),
  });
}

function turnRunning(core: Core): boolean {
  return core.turn !== null && !core.turn.done;
}

function turnUnfinished(core: Core): boolean {
  return turnRunning(core) || (core.turn !== null && core.turnHeldWhileListening);
}

function voicePlaying(core: Core): boolean {
  return core.phase === 'speaking' || (core.turn?.pending.length ?? 0) > 0;
}

function listenOverTheTurn(core: Core): void {
  if (core.turn === null) return;
  if (voicePlaying(core) || core.turn.caption.cut) {
    silenceTurn(core);
    return;
  }
  core.turnHeldWhileListening = true;
}

function leaveListening(core: Core): void {
  if (core.turnHeldWhileListening) backToTheTurn(core);
  else core.phase = 'idle';
}

function keepListeningThroughTheTurn(core: Core): void {
  if (core.conversation !== 'open' || !voiceOn(core) || !turnRunning(core)) return;
  const seconds = windowSeconds(core);
  send(core, { kind: 'follow_up', seconds });
  arm(core, {
    name: 'turn_listening',
    delayMs: (seconds * MS_PER_SECOND) / TURN_LISTENING_REFRESHES_PER_WINDOW,
    task: () => {
      keepListeningThroughTheTurn(core);
    },
  });
}

function openConversation(core: Core): void {
  core.conversation = 'open';
  core.hungUpAt = null;
  armWindow(core);
}

function fallAsleep(core: Core, sleep: { tone: boolean; keepCapturedSpeech?: boolean }): void {
  if (core.conversation !== 'open') return;
  const keepCapturedSpeech = sleep.keepCapturedSpeech === true;
  core.conversation = 'asleep';
  core.noticeWindow = null;
  if (keepCapturedSpeech) core.hungUpAt = core.options.clock.now().getTime();
  cancelTimer(core, 'conversation');
  send(core, {
    kind: 'follow_up',
    seconds: null,
    ...(keepCapturedSpeech ? { keepCapturedSpeech } : {}),
  });
  if (core.phase === 'listening' && core.talk === 'none') leaveListening(core);
  if (sleep.tone && speaksAloud(core.options.settings()))
    send(core, { kind: 'tone', tone: 'asleep' });
}

function healthReported(core: Core, problem: MicrophoneProblem | null): void {
  core.reportedProblem = problem;
  if (problem === core.microphoneProblem) {
    cancelTimer(core, 'health');
    return;
  }
  if (core.timers.has('health')) return;
  arm(core, {
    name: 'health',
    delayMs: HEALTH_SETTLE_MS,
    task: () => {
      core.microphoneProblem = core.reportedProblem;
      changeReason(core);
    },
  });
}

function personAddressesIt(core: Core, overlapsAssistant: boolean): boolean {
  const { phase, talk } = core;
  return (
    !overlapsAssistant &&
    phase !== 'speaking' &&
    phase !== 'thinking' &&
    core.reason === null &&
    core.dictation === null &&
    core.awaitingDictation === null &&
    (talk !== 'none' ||
      core.conversation === 'open' ||
      phase === 'listening' ||
      phase === 'waiting')
  );
}

function awaitsHeldTranscript(core: Core): boolean {
  return core.timers.has(HELD_TRANSCRIPT);
}

function backFromSpeech(core: Core): void {
  cancelTimer(core, 'heard_nothing');
  const before = core.beforeSpeech;
  core.beforeSpeech = null;
  if (before === null || core.phase !== 'listening' || core.talk !== 'none') return;
  if (awaitsHeldTranscript(core)) return;
  if (before === 'thinking') {
    backToTheTurn(core);
    return;
  }
  if (before === 'waiting') core.phase = 'waiting';
  else leaveListening(core);
}

function backToTheTurn(core: Core): void {
  core.continuing = false;
  core.turnHeldWhileListening = false;
  const { turn } = core;
  if (turn === null) {
    core.phase = 'idle';
    return;
  }
  core.phase = turn.pending.length > 0 ? 'speaking' : 'thinking';
  if (turn.held !== '' && voiceOn(core) && !turn.caption.cut) {
    const speechId = core.options.newId();
    turn.pending.push({ speechId, length: turn.held.length });
    speak(core, { speechId, text: turn.held });
    turn.held = '';
    core.phase = 'speaking';
    return;
  }
  if (turn.done && turn.pending.length === 0) finishTurn(core);
}

function continuableNow(core: Core): boolean {
  const { continuable, turn } = core;
  if (continuable === null || turn?.id !== continuable.turnId) return false;
  if (turn.acted) return false;
  if (!voiceOn(core) && turn.caption.text !== '') return false;
  return core.options.clock.now().getTime() - continuable.endedAt <= CONTINUE_WINDOW_MS;
}

function silenceAnnouncements(core: Core, { stopSent }: { stopSent: boolean }): void {
  if (core.announcements.size === 0) return;
  core.announcements.clear();
  if (!stopSent) send(core, { kind: 'stop_speaking' });
}

function leaveConversation(core: Core): void {
  const turnWasSpeaking = (core.turn?.pending.length ?? 0) > 0;
  silenceTurn(core);
  silenceAnnouncements(core, { stopSent: turnWasSpeaking });
  core.phase = 'idle';
  core.talk = 'none';
  cancelTimer(core, 'listen');
  cancelTimer(core, HELD_TRANSCRIPT);
}

function interruptTurn(core: Core): void {
  if (core.turn === null) return;
  const open = core.turn;
  silenceTurn(core);
  if (!open.done) {
    core.interruptedTurnId = open.id;
    core.options.brain?.interrupt(open.id);
    core.turn = open;
    showTurn(core, { outcome: 'canceled' });
  }
  core.turn = null;
}

function giveWayToANewRequest(core: Core): void {
  if (core.projectConversation === null) {
    interruptTurn(core);
    return;
  }
  if (core.turn === null) return;
  const open = core.turn;
  silenceTurn(core);
  core.turn = open;
  if (!open.done) showTurn(core, { cut: true });
  core.turn = null;
}

function finishTurn(core: Core): void {
  if (core.turn === null) return;
  const finished = core.turn;
  const foreground = core.phase === 'thinking' || core.phase === 'speaking';
  const waits = finished.waitsForYou && !finished.caption.cut;
  core.turn = null;
  unduck(core);
  if (foreground) core.phase = waits ? 'waiting' : 'idle';
  const opensWindow = speaksAloud(core.options.settings()) && finished.listensAfter;
  const noticeWindowOpens = opensWindow && finished.notice && core.conversation === 'open';
  core.noticeWindow = noticeWindowOpens ? finished.id : null;
  if (opensWindow) armWindow(core);
  sendQueuedRequests(core);
  openTheTurnTakenAfter(core);
}

function speechAlreadyEnded(core: Core): void {
  const { turn } = core;
  if (turn === null || !turn.done || turn.pending.length === 0) return;
  turn.pending = [];
  showTurn(core, { voiced: turn.caption.text.length });
  finishTurn(core);
}

function openTurn(core: Core, opening: { id: string; listensAfter?: boolean }): void {
  const { id, listensAfter = true } = opening;
  core.turn = {
    id,
    published: '',
    caption: {
      id,
      assistantId: core.assistantId,
      role: 'assistant',
      text: '',
      at: core.options.clock.now().toISOString(),
      voiced: 0,
      cut: false,
      outcome: 'open',
    },
    pending: [],
    done: false,
    waitsForYou: false,
    listensAfter,
    acted: false,
    held: '',
    notice: false,
  };
  core.noticeWindow = null;
  core.phase = 'thinking';
}

function noticeAnswered(core: Core): string | null {
  return core.turn === null ? core.noticeWindow : null;
}

function sendToBrain(
  core: Core,
  turn: { turnId: string; text: string; answersNotice?: string | null },
): void {
  const { options } = core;
  const answersNotice = turn.answersNotice ?? null;
  const current = options.settings();
  options.brain?.send({
    turnId: turn.turnId,
    text: turn.text,
    name: current.name,
    model: current.model,
    persona: options.persona(),
    ...(answersNotice === null ? {} : { answersNotice }),
  });
}

function startTurn(core: Core, request: { text: string; answersNotice: string | null }): void {
  const turnId = core.options.newId();
  openTurn(core, { id: turnId });
  sendToBrain(core, { turnId, ...request });
  keepListeningThroughTheTurn(core);
}

function typesAhead(core: Core): boolean {
  return core.projectConversation?.canType === true;
}

function holdForTheTurn(core: Core, request: QueuedRequest): void {
  personLine(core, { ...request, outcome: 'open' });
  if (typesAhead(core)) {
    const turnId = core.options.newId();
    core.typedAhead.push({ ...request, turnId });
    sendToBrain(core, { turnId, text: request.text });
  } else {
    core.queued.push(request);
  }
  keepListeningThroughTheTurn(core);
}

function waitForTheTurn(core: Core, request: QueuedRequest): void {
  core.talk = 'none';
  core.continuable = null;
  if (core.phase === 'speaking') silenceTurn(core);
  unduck(core);
  holdForTheTurn(core, request);
  if (core.turnHeldWhileListening) leaveListening(core);
  else core.phase = 'thinking';
}

function silenceAndPassOn(core: Core, request: QueuedRequest): void {
  core.continuable = null;
  leaveConversation(core);
  holdForTheTurn(core, request);
}

function settleTypedAhead(
  core: Core,
  settled: { turnId: string; outcome: AssistantCaption['outcome'] },
): boolean {
  const index = core.typedAhead.findIndex((each) => each.turnId === settled.turnId);
  if (index < 0) return false;
  const [taken] = core.typedAhead.splice(index, 1);
  if (taken !== undefined) {
    personLine(core, { id: taken.id, text: taken.text, at: taken.at, outcome: settled.outcome });
  }
  return true;
}

function sendQueuedRequests(core: Core): void {
  if (core.queued.length === 0 || turnRunning(core) || core.reason !== null) return;
  const queued = core.queued.splice(0);
  for (const each of queued) {
    personLine(core, { id: each.id, text: each.text, at: each.at, outcome: 'done' });
  }
  cancelTimer(core, 'conversation');
  startTurn(core, { text: queued.map((each) => each.text).join(' '), answersNotice: null });
  if (!speaksAloud(core.options.settings())) armWindow(core);
}

function dropQueuedRequests(core: Core): void {
  for (const each of core.queued.splice(0)) {
    personLine(core, { id: each.id, text: each.text, at: each.at, outcome: 'canceled' });
  }
}

function voiceOn(core: Core): boolean {
  return speaksAloud(core.options.settings());
}

function waitsInItsTerminal(core: Core): boolean {
  return core.projectConversation?.waitingInTerminal === true;
}

function holdsSpokenRequests(core: Core): boolean {
  return (
    core.projectConversation?.canType === true &&
    (core.options.settings().projectRequestDelayMs > 0 || waitsInItsTerminal(core))
  );
}

function personLine(
  core: Core,
  line: { id: string; text: string; at?: string; outcome: AssistantCaption['outcome'] },
): void {
  core.options.onCaption({
    id: line.id,
    assistantId: core.assistantId,
    role: 'person',
    text: line.text,
    at: line.at ?? core.options.clock.now().toISOString(),
    voiced: 0,
    cut: false,
    outcome: line.outcome,
  });
}

function holdRequest(core: Core, request: { text: string; id: string }): void {
  const delayMs = core.options.settings().projectRequestDelayMs;
  core.pendingRequest = {
    id: core.pendingRequest?.id ?? request.id,
    text: request.text,
    sendsAt: new Date(core.options.clock.now().getTime() + delayMs).toISOString(),
  };
  if (core.phase === 'listening') leaveListening(core);
  armWindow(core);
  arm(core, {
    name: 'pending_request',
    delayMs,
    task: () => {
      sendPendingRequest(core);
    },
  });
}

function sendPendingRequest(core: Core): void {
  if (core.pendingRequest === null || waitsInItsTerminal(core)) return;
  const sent = core.pendingRequest;
  core.pendingRequest = null;
  cancelTimer(core, 'pending_request');
  if (turnRunning(core) && typesAhead(core)) {
    waitForTheTurn(core, {
      id: sent.id,
      text: sent.text,
      at: core.options.clock.now().toISOString(),
    });
    return;
  }
  personLine(core, { id: sent.id, text: sent.text, outcome: 'done' });
  giveWayToANewRequest(core);
  cancelTimer(core, 'conversation');
  startTurn(core, { text: sent.text, answersNotice: null });
  if (!speaksAloud(core.options.settings())) armWindow(core);
}

function dropPendingRequest(core: Core): void {
  if (core.pendingRequest === null) return;
  const dropped = core.pendingRequest;
  core.pendingRequest = null;
  cancelTimer(core, 'pending_request');
  personLine(core, { id: dropped.id, text: dropped.text, outcome: 'canceled' });
}

function changeVolume(core: Core, step: number): void {
  const current = core.options.settings();
  const speechVolume =
    Math.round(Math.min(1, Math.max(0, current.speechVolume + step)) * VOLUME_STEPS) / VOLUME_STEPS;
  core.options.changeSettings(
    speechVolume > 0 ? { speechVolume, voiceOn: true } : { speechVolume, voiceOn: current.voiceOn },
  );
}

function listenUntilQuiet(core: Core): void {
  arm(core, {
    name: 'listen',
    delayMs: LISTEN_TIMEOUT_MS,
    task: () => {
      if (core.phase !== 'listening' || core.talk === 'hold') return;
      core.talk = 'none';
      leaveListening(core);
    },
  });
}

function beginListening(core: Core, mode: Talk): void {
  listenOverTheTurn(core);
  cancelTimer(core, HELD_TRANSCRIPT);
  core.phase = 'listening';
  core.talk = mode;
}

function silenceForTheHold(core: Core): void {
  cancelTimer(core, HOLD_OVER_SPEECH);
  if (voicePlaying(core)) silenceTurn(core);
}

function pressOverTheSpeech(core: Core): void {
  core.turnHeldWhileListening = true;
  core.ducked = true;
  send(core, { kind: 'duck', ducked: true });
  arm(core, {
    name: HOLD_OVER_SPEECH,
    delayMs: TAP_MS,
    task: () => {
      silenceForTheHold(core);
    },
  });
  cancelTimer(core, HELD_TRANSCRIPT);
  core.phase = 'listening';
  core.talk = 'hold';
}

function beginHold(core: Core): void {
  const speechGoesOn = core.turn !== null && !core.turn.caption.cut && voicePlaying(core);
  if (speechGoesOn) pressOverTheSpeech(core);
  else beginListening(core, 'hold');
}

function endListening(core: Core): void {
  core.talk = 'none';
  cancelTimer(core, 'listen');
  const heldMs = core.options.clock.now().getTime() - core.pressedAt;
  core.heldTranscriptsOwed += 1;
  arm(core, {
    name: HELD_TRANSCRIPT,
    delayMs: Math.max(TRANSCRIPTION_GRACE_MS, heldMs),
    task: () => {
      if (core.phase === 'listening' && core.talk === 'none') leaveListening(core);
    },
  });
}

function settleHeldTranscript(core: Core): boolean {
  const owed = core.heldTranscriptsOwed > 0;
  core.heldTranscriptsOwed = Math.max(0, core.heldTranscriptsOwed - 1);
  return owed;
}

function heldTranscriptDropped(core: Core): void {
  settleHeldTranscript(core);
  if (!awaitsHeldTranscript(core)) return;
  cancelTimer(core, HELD_TRANSCRIPT);
  if (core.beforeSpeech !== null) return;
  if (core.phase === 'listening' && core.talk === 'none') leaveListening(core);
}

function keepUntakenHeldTranscript(
  core: Core,
  untaken: { heard: HeardUtterance; owed: boolean },
): void {
  const { heard, owed } = untaken;
  if (!owed || heard.text.trim() === '') return;
  personLine(core, { id: heard.id, text: heard.text, at: heard.at, outcome: 'failed' });
}

function refreshHours(core: Core): void {
  core.outsideHours = !withinListeningHours(
    core.options.settings().listeningHours,
    core.options.clock.now(),
  );
}

function watchHours(core: Core): void {
  arm(core, {
    name: 'hours',
    delayMs: HOURS_CHECK_MS,
    task: () => {
      refreshHours(core);
      watchHours(core);
    },
  });
}

function deliverDictation(core: Core, heard: { text: string; id: string }): boolean {
  const sessionId = core.dictation?.sessionId ?? core.awaitingDictation;
  if (sessionId === null) return false;
  if (heard.text.trim() !== '') {
    core.dictation = null;
    core.awaitingDictation = null;
    cancelTimer(core, 'dictation');
    core.options.onDictation({ sessionId, utteranceId: heard.id, text: heard.text });
  }
  return true;
}

interface HeardUtterance {
  text: string;
  id: string;
  at: string;
  overlapsOwnVoice: boolean;
}

type Addressed = Exclude<Interruption, 'noise'>;

interface PersonRequest {
  joined: boolean;
  request: string;
  captionId: string;
  captionAt: string;
}

function backAfterIgnored(core: Core, before: Phase | null): void {
  if (before === null || core.phase !== 'listening' || core.talk !== 'none') return;
  if (before === 'thinking') backToTheTurn(core);
  else if (before === 'waiting') core.phase = 'waiting';
  else leaveListening(core);
}

function capturedBeforeTheHangUp(core: Core, heard: HeardUtterance): boolean {
  if (core.hungUpAt === null) return false;
  const capturedAt = Date.parse(heard.at);
  return !Number.isNaN(capturedAt) && capturedAt <= core.hungUpAt + HANG_UP_AUDIO_SLACK_MS;
}

function addressedKind(
  core: Core,
  utterance: { heard: HeardUtterance; before: Phase | null; owed: boolean },
): Addressed | null {
  const { heard, before, owed } = utterance;
  const inTheCall = core.conversation === 'open' || capturedBeforeTheHangUp(core, heard);
  const listeningOpen = inTheCall && core.phase !== 'speaking' && core.talk === 'none';
  if (listeningOpen && heard.overlapsOwnVoice) {
    backAfterIgnored(core, before);
    return null;
  }
  const addressed = core.phase !== 'idle' || core.talk !== 'none' || inTheCall;
  if (!addressed || core.reason !== null) {
    keepUntakenHeldTranscript(core, { heard, owed });
    return null;
  }
  const current = core.options.settings();
  const kind = interruptionOf(heard.text, {
    wakePhrases: wakePhrasesOf(current),
    stopPhrases: current.stopPhrases,
    closingPhrases: current.closingPhrases,
  });
  if (kind === 'noise') {
    unduck(core);
    backAfterIgnored(core, before);
    return null;
  }
  return kind;
}

function reviewsBeforeSending(core: Core): boolean {
  return core.options.settings().reviewBeforeSending && core.options.brain?.canPlace?.() === true;
}

function placeForReview(
  core: Core,
  utterance: { heard: HeardUtterance; before: Phase | null },
): void {
  const { heard, before } = utterance;
  const place = core.options.brain?.place;
  if (place === undefined) return;
  core.talk = 'none';
  core.continuable = null;
  unduck(core);
  if (before !== null) backAfterIgnored(core, before);
  else if (core.phase === 'listening') leaveListening(core);
  const text = core.draftInTheBox ? ` ${heard.text}` : heard.text;
  core.draftInTheBox = true;
  void place({ draftId: heard.id, text }).then((outcome) => {
    if (outcome === 'placed') return;
    personLine(core, { id: heard.id, text: heard.text, at: heard.at, outcome: 'failed' });
    publish(core);
  });
  armWindow(core);
}

function heldOrDropped(
  core: Core,
  utterance: { heard: HeardUtterance; kind: Addressed; before: Phase | null },
): boolean {
  const { heard, kind, before } = utterance;
  const wakePhrases = wakePhrasesOf(core.options.settings());
  if (core.pendingRequest !== null && dropsPendingRequest(heard.text, wakePhrases)) {
    core.talk = 'none';
    if (core.phase === 'listening') leaveListening(core);
    dropPendingRequest(core);
    armWindow(core);
    return true;
  }
  if (kind === 'request' && noticeAnswered(core) === null && reviewsBeforeSending(core)) {
    placeForReview(core, { heard, before });
    return true;
  }
  const holds = core.pendingRequest !== null || holdsSpokenRequests(core);
  if (kind === 'request' && noticeAnswered(core) === null && holds) {
    core.talk = 'none';
    core.continuable = null;
    holdRequest(core, { text: heard.text, id: heard.id });
    return true;
  }
  return false;
}

function joinsTheTurn(core: Core, joining: Continuable | null): boolean {
  return joining !== null && core.turn?.id === joining.turnId && !core.turn.acted;
}

function waitsForTheTurn(core: Core, joining: Continuable | null): boolean {
  return turnUnfinished(core) && !joinsTheTurn(core, joining);
}

function showPersonRequest(
  core: Core,
  utterance: { heard: HeardUtterance; kind: Addressed; joining: Continuable | null },
): PersonRequest {
  const { heard, kind, joining } = utterance;
  const joined = kind === 'request' && joining !== null && joinsTheTurn(core, joining);
  const request = joined ? `${joining.text} ${heard.text}` : heard.text;
  const captionId = joined ? joining.captionId : heard.id;
  const captionAt = joined ? joining.at : heard.at;
  personLine(core, { id: captionId, text: request, at: captionAt, outcome: 'done' });
  return { joined, request, captionId, captionAt };
}

function answerRequest(
  core: Core,
  answered: { person: PersonRequest; overlapsOwnVoice: boolean },
): void {
  const { joined, request, captionId, captionAt } = answered.person;
  if (joined && core.turn !== null && core.turn.caption.text !== '') showTurn(core, { cut: true });
  const answersNotice = noticeAnswered(core);
  giveWayToANewRequest(core);
  cancelTimer(core, 'conversation');
  startTurn(core, { text: request, answersNotice });
  if (core.turn !== null && !answered.overlapsOwnVoice) {
    core.continuable = {
      turnId: core.turn.id,
      text: request,
      captionId,
      at: captionAt,
      endedAt: core.options.clock.now().getTime(),
    };
  }
  if (!speaksAloud(core.options.settings())) armWindow(core);
}

function idleAfterListening(core: Core): void {
  if (core.phase === 'listening') leaveListening(core);
  else if (core.phase === 'waiting') core.phase = 'idle';
}

function obeyCommand(core: Core, kind: Addressed): void {
  switch (kind) {
    case 'cancel':
      interruptTurn(core);
      leaveConversation(core);
      return;
    case 'quiet':
      core.options.changeSettings({ voiceOn: false });
      leaveConversation(core);
      return;
    case 'voice_back':
      core.options.changeSettings({ voiceOn: true });
      idleAfterListening(core);
      return;
    case 'louder':
    case 'softer':
      changeVolume(core, kind === 'louder' ? VOLUME_STEP : -VOLUME_STEP);
      idleAfterListening(core);
      return;
    default:
      leaveConversation(core);
  }
}

function passedToTheTurn(
  core: Core,
  utterance: { heard: HeardUtterance; kind: Addressed; joining: Continuable | null },
): boolean {
  const { heard, kind, joining } = utterance;
  const request = { id: heard.id, text: heard.text, at: heard.at };
  if (kind === 'request' && waitsForTheTurn(core, joining)) {
    waitForTheTurn(core, request);
    return true;
  }
  if ((kind === 'stop' || kind === 'cancel') && turnRunning(core)) {
    silenceAndPassOn(core, request);
    return true;
  }
  return false;
}

function onUtterance(core: Core, heard: HeardUtterance): void {
  cancelTimer(core, 'heard_nothing');
  const before = core.beforeSpeech;
  core.beforeSpeech = null;
  const joining = core.continuing ? core.continuable : null;
  core.continuing = false;
  const owed = settleHeldTranscript(core);
  if (deliverDictation(core, heard)) return;
  const kind = addressedKind(core, { heard, before, owed });
  if (kind === null) return;
  if (!heard.overlapsOwnVoice) speechAlreadyEnded(core);
  cancelTimer(core, 'noise');
  cancelTimer(core, 'listen');
  cancelTimer(core, HELD_TRANSCRIPT);
  if (heldOrDropped(core, { heard, kind, before })) return;
  if (passedToTheTurn(core, { heard, kind, joining })) return;
  const person = showPersonRequest(core, { heard, kind, joining });
  core.continuable = null;
  if (kind === 'wake' && core.phase === 'listening') {
    listenUntilQuiet(core);
    return;
  }
  core.talk = 'none';
  if (kind === 'request') {
    answerRequest(core, { person, overlapsOwnVoice: heard.overlapsOwnVoice });
    return;
  }
  if (kind === 'close') {
    hangUp(core, { tone: true });
    return;
  }
  obeyCommand(core, kind);
  armWindow(core);
}

function wakeUp(core: Core, wake: { requestFollows?: boolean }): boolean {
  refreshHours(core);
  if (!wakeAllowed(core)) return false;
  listenOverTheTurn(core);
  core.phase = 'listening';
  listenUntilQuiet(core);
  openConversation(core);
  if (wake.requestFollows === true) {
    arm(core, { name: 'request_text', delayMs: REQUEST_TEXT_WAIT_MS, task: () => undefined });
  }
  return true;
}

function openPersonSpeech(core: Core, started: SpeechStarted): void {
  const endedBefore = Date.parse(started.at) <= core.speechEndedAt;
  core.personSpeaking = !started.overlapsAssistant && !endedBefore;
}

function closePersonSpeech(core: Core, endedAt: string): void {
  core.personSpeaking = false;
  const audioTime = Date.parse(endedAt);
  if (!Number.isNaN(audioTime)) core.speechEndedAt = audioTime;
}

function onSpeechStarted(core: Core, started: SpeechStarted): void {
  const { overlapsAssistant } = started;
  openPersonSpeech(core, started);
  cancelTimer(core, 'noise');
  if (!overlapsAssistant && core.phase === 'thinking' && continuableNow(core)) {
    core.beforeSpeech = 'thinking';
    core.continuing = true;
    core.phase = 'listening';
    cancelTimer(core, 'heard_nothing');
  } else if (personAddressesIt(core, overlapsAssistant)) {
    core.beforeSpeech ??= core.phase;
    core.phase = 'listening';
    cancelTimer(core, 'heard_nothing');
  }
  if (!overlapsAssistant && core.phase !== 'speaking') cancelTimer(core, 'conversation');
  if ((core.phase === 'speaking' || overlapsAssistant) && !core.ducked && core.turn !== null) {
    core.ducked = true;
    send(core, { kind: 'duck', ducked: true });
  }
}

function onSpeechEnded(core: Core, endedAt: string): void {
  closePersonSpeech(core, endedAt);
  if (core.ducked) {
    arm(core, {
      name: 'noise',
      delayMs: NOISE_GRACE_MS,
      task: () => {
        unduck(core);
      },
    });
  }
  if (core.turn === null && !core.timers.has('conversation')) armWindow(core);
  if (core.beforeSpeech !== null) {
    arm(core, {
      name: 'heard_nothing',
      delayMs: HEARD_NOTHING_MS,
      task: () => {
        backFromSpeech(core);
      },
    });
  }
}

function onMicrophoneTaken(core: Core, by: string): void {
  core.takenBy = by;
  fallAsleep(core, { tone: false });
  if (core.talk === 'none' && core.phase === 'listening') {
    leaveListening(core);
    cancelTimer(core, 'listen');
  }
}

function microphoneProblemOf(
  health: Extract<VoiceEvent, { kind: 'microphone_health' }>,
): MicrophoneProblem | null {
  if (health.delivering) return null;
  return PROBLEM_REASONS[health.problem ?? 'silent'];
}

function onHeard(core: Core, utterance: MicrophoneUtterance): void {
  if (core.options.takeUtterance?.(utterance) === true) return;
  onUtterance(core, {
    text: utterance.text,
    id: utterance.id,
    at: utterance.capturedAt,
    overlapsOwnVoice: utterance.overlapsAssistantSpeech,
  });
}

function followPushToTalkKey(core: Core, pressed: boolean): void {
  const { capture } = talkFrom(core, pressed ? 'press' : 'release');
  if (capture?.kind === 'cancel_hold') send(core, capture);
}

function followVoice(core: Core, event: VoiceEvent): void {
  switch (event.kind) {
    case 'speech_started':
      onSpeechStarted(core, event);
      break;
    case 'speech_ended':
      onSpeechEnded(core, event.at);
      break;
    case 'utterance_dropped':
      cancelTimer(core, 'request_text');
      heldTranscriptDropped(core);
      backFromSpeech(core);
      break;
    case 'utterance':
      cancelTimer(core, 'request_text');
      onHeard(core, event.utterance);
      break;
    case 'spoken':
      onSpoken(core, { speechId: event.speechId, completed: event.completed });
      break;
    case 'microphone_taken':
      onMicrophoneTaken(core, event.by);
      break;
    case 'microphone_released':
      core.takenBy = null;
      break;
    case 'microphone_health':
      healthReported(core, microphoneProblemOf(event));
      break;
    case 'push_to_talk':
      followPushToTalkKey(core, event.pressed);
      break;
    default:
      break;
  }
}

function onVoice(core: Core, event: VoiceEvent): void {
  if (event.kind === 'levels') {
    const { kind: _kind, ...levels } = event;
    core.options.onLevels(levels);
    return;
  }
  if (event.kind === 'wake' && !wakeUp(core, event)) return;
  followVoice(core, event);
  publish(core);
}

function onSpoken(core: Core, spoken: { speechId: string; completed: boolean }): void {
  if (core.announcements.delete(spoken.speechId)) {
    if (core.announcements.size === 0 && core.turn === null && core.phase === 'speaking') {
      core.phase = 'idle';
    }
    return;
  }
  const { turn } = core;
  if (turn === null) return;
  const piece = turn.pending.find((each) => each.speechId === spoken.speechId);
  if (piece === undefined) return;
  turn.pending = turn.pending.filter((each) => each !== piece);
  if (spoken.completed) showTurn(core, { voiced: turn.caption.voiced + piece.length });
  if (turn.pending.length === 0 && turn.done) finishTurn(core);
}

function adoptsServiceTurn(core: Core, event: BrainEvent): boolean {
  return (
    event.kind === 'piece' &&
    (core.turn === null || core.turn.done) &&
    !speechBlocked(core) &&
    core.handedOverTo === null &&
    (core.phase === 'idle' || core.phase === 'waiting')
  );
}

function takeTypedAhead(core: Core, turnId: string): void {
  if (!settleTypedAhead(core, { turnId, outcome: 'done' })) return;
  if (speechBlocked(core)) return;
  if (core.turn?.done === true) core.takenAfterTheTurn = { turnId, events: [] };
  if (core.turn !== null) return;
  openTurn(core, { id: turnId });
  keepListeningThroughTheTurn(core);
}

function openTheTurnTakenAfter(core: Core): void {
  const taken = core.takenAfterTheTurn;
  if (taken === null || core.turn !== null) return;
  core.takenAfterTheTurn = null;
  openTurn(core, { id: taken.turnId });
  keepListeningThroughTheTurn(core);
  for (const event of taken.events) onBrain(core, event);
}

function heldForTheTurnBefore(core: Core, event: BrainEvent): boolean {
  const taken = core.takenAfterTheTurn;
  if (taken?.turnId !== event.turnId) return false;
  if (core.turn === null) {
    openTheTurnTakenAfter(core);
    return false;
  }
  taken.events.push(event);
  return true;
}

function adoptStartedTurn(core: Core, event: Extract<BrainEvent, { kind: 'started' }>): void {
  if (event.source === 'voice') {
    takeTypedAhead(core, event.turnId);
    return;
  }
  if (speechBlocked(core) || core.turn?.id === event.turnId) return;
  if (core.turn !== null) silenceTurn(core);
  if (event.source === 'typed') {
    personLine(core, { id: `${event.turnId}-person`, text: event.text, outcome: 'done' });
  }
  openTurn(core, { id: event.turnId, listensAfter: false });
}

function onPiece(core: Core, piece: { turn: Turn; text: string }): void {
  const { turn, text } = piece;
  showTurn(core, { text: turn.caption.text + text });
  if ((core.continuing || core.turnHeldWhileListening) && core.phase === 'listening') {
    turn.held += text;
    return;
  }
  if (
    !turn.caption.cut &&
    voiceOn(core) &&
    (core.phase === 'thinking' || core.phase === 'speaking')
  ) {
    const speechId = core.options.newId();
    turn.pending.push({ speechId, length: text.length });
    speak(core, { speechId, text });
    core.phase = 'speaking';
  }
}

function onTurnFailed(core: Core, failed: Turn): void {
  silenceTurn(core);
  core.turn = failed;
  showTurn(core, { outcome: 'failed' });
  core.turn = null;
  if (core.phase === 'thinking' || core.phase === 'speaking') core.phase = 'idle';
  sendQueuedRequests(core);
  openTheTurnTakenAfter(core);
}

function followBrain(
  core: Core,
  turnEvent: { turn: Turn; event: Exclude<BrainEvent, { kind: 'started' }> },
): void {
  const { turn, event } = turnEvent;
  switch (event.kind) {
    case 'piece':
      onPiece(core, { turn, text: event.text });
      break;
    case 'acted':
      turn.acted = true;
      break;
    case 'done':
      if (event.cut === true) silenceTurn(core);
      turn.done = true;
      turn.waitsForYou = event.waitsForYou;
      turn.notice = event.notice === true;
      showTurn(core, { outcome: 'done' });
      if (turn.pending.length === 0 && !core.continuing && !core.turnHeldWhileListening) {
        finishTurn(core);
      }
      break;
    case 'failed':
      onTurnFailed(core, turn);
      break;
  }
}

function onBrain(core: Core, event: BrainEvent): void {
  if (event.turnId === core.interruptedTurnId) return;
  if (heldForTheTurnBefore(core, event)) return;
  if (event.kind === 'started') {
    core.draftInTheBox = false;
    adoptStartedTurn(core, event);
    publish(core);
    return;
  }
  if (
    event.kind === 'failed' &&
    settleTypedAhead(core, { turnId: event.turnId, outcome: 'failed' })
  ) {
    publish(core);
    return;
  }
  if (
    event.kind === 'done' &&
    event.cut === true &&
    settleTypedAhead(core, { turnId: event.turnId, outcome: 'canceled' })
  ) {
    publish(core);
    return;
  }
  if (core.turn?.id !== event.turnId && adoptsServiceTurn(core, event)) {
    openTurn(core, { id: event.turnId });
  }
  const { turn } = core;
  if (turn?.id !== event.turnId) return;
  followBrain(core, { turn, event });
  publish(core);
}

function endDictation(core: Core, sessionId: string): void {
  core.dictation = null;
  core.awaitingDictation = sessionId;
  arm(core, {
    name: 'dictation',
    delayMs: TRANSCRIPTION_GRACE_MS,
    task: () => {
      core.awaitingDictation = null;
    },
  });
}

function dictateFrom(
  core: Core,
  request: { action: TalkAction; target: DictationTarget },
): TalkOutcome {
  const { action, target } = request;
  if (core.reason !== null || !core.ownsMicrophone) return 'unavailable';
  const now = core.options.clock.now().getTime();
  const start = (mode: Dictation['mode']) => {
    if (core.phase === 'speaking') leaveConversation(core);
    cancelTimer(core, 'dictation');
    core.awaitingDictation = null;
    core.dictation = { ...target, mode, pressedAt: now };
  };
  const { dictation } = core;
  if (action === 'press') {
    start('hold');
  } else if (action === 'release') {
    if (dictation?.mode !== 'hold') return 'accepted';
    if (now - dictation.pressedAt < TAP_MS) core.dictation = { ...dictation, mode: 'tap' };
    else endDictation(core, dictation.sessionId);
  } else if (dictation === null) {
    start('tap');
  } else {
    endDictation(core, dictation.sessionId);
  }
  return 'accepted';
}

interface TalkStep {
  outcome: TalkOutcome;
  capture: VoiceCommand | null;
}

function hangUp(core: Core, sleep: { tone: boolean }): void {
  core.talk = 'none';
  cancelTimer(core, 'listen');
  cancelTimer(core, HELD_TRANSCRIPT);
  if (core.phase === 'listening') leaveListening(core);
  else if (core.phase === 'waiting') core.phase = 'idle';
  fallAsleep(core, { ...sleep, keepCapturedSpeech: true });
}

function startCall(core: Core): void {
  send(core, { kind: 'ask_microphone' });
  openConversation(core);
  keepListeningThroughTheTurn(core);
}

function toggleCall(core: Core): void {
  if (core.conversation === 'open') hangUp(core, { tone: false });
  else startCall(core);
}

function holdBecameATap(core: Core): void {
  core.talk = 'none';
  cancelTimer(core, 'listen');
  if (core.timers.has(HOLD_OVER_SPEECH)) {
    cancelTimer(core, HOLD_OVER_SPEECH);
    unduck(core);
  }
  leaveListening(core);
  toggleCall(core);
}

function talkFrom(core: Core, action: TalkAction): TalkStep {
  if (core.reason !== null || !core.ownsMicrophone)
    return { outcome: 'unavailable', capture: null };
  const now = core.options.clock.now().getTime();
  if (action === 'press') {
    send(core, { kind: 'ask_microphone' });
    beginHold(core);
    core.pressedAt = now;
    cancelTimer(core, 'listen');
    return { outcome: 'accepted', capture: { kind: 'talk', action } };
  }
  if (action === 'tap') {
    toggleCall(core);
    return { outcome: 'accepted', capture: null };
  }
  if (core.talk !== 'hold') return { outcome: 'accepted', capture: { kind: 'talk', action } };
  if (now - core.pressedAt < TAP_MS) {
    holdBecameATap(core);
    return { outcome: 'accepted', capture: { kind: 'cancel_hold' } };
  }
  if (core.timers.has(HOLD_OVER_SPEECH)) silenceForTheHold(core);
  endListening(core);
  return { outcome: 'accepted', capture: { kind: 'talk', action } };
}

function stopListening(core: Core): void {
  core.talk = 'none';
  cancelTimer(core, 'listen');
  cancelTimer(core, HELD_TRANSCRIPT);
  if (core.phase === 'listening') leaveListening(core);
  core.dictation = null;
  core.awaitingDictation = null;
}

function leaveForGood(core: Core): void {
  core.hungUpAt = null;
  dropQueuedRequests(core);
  leaveConversation(core);
  fallAsleep(core, { tone: false });
  core.dictation = null;
  core.awaitingDictation = null;
}

function yieldMicrophone(core: Core): MicrophoneHandOver {
  const inCall = core.conversation === 'open';
  core.talk = 'none';
  if (core.phase === 'listening' && core.beforeSpeech !== null) backFromSpeech(core);
  stopListening(core);
  fallAsleep(core, { tone: false });
  unduck(core);
  cancelTimer(core, 'turn_listening');
  core.ownsMicrophone = false;
  core.personSpeaking = false;
  publish(core);
  return { inCall };
}

function takeMicrophone(core: Core, { inCall }: MicrophoneHandOver): void {
  core.ownsMicrophone = true;
  if (inCall && core.reason === null) startCall(core);
  publish(core);
}

type LifecycleControls = Pick<
  AssistantRuntime,
  | 'start'
  | 'status'
  | 'dispose'
  | 'settingsChanged'
  | 'setVoiceProblem'
  | 'setMuted'
  | 'stopSpeaking'
  | 'interruptRootTurn'
  | 'yieldMicrophone'
  | 'takeMicrophone'
>;

function startRuntime(core: Core): void {
  const { voice, brain } = core.options;
  if (voice !== null) {
    core.subscriptions.push(
      voice.listen((event) => {
        onVoice(core, event);
      }),
    );
  }
  if (brain !== null) {
    core.subscriptions.push(
      brain.listen((event) => {
        onBrain(core, event);
      }),
    );
  }
  refreshHours(core);
  watchHours(core);
  publish(core);
}

function followSettings(core: Core): void {
  refreshHours(core);
  if (!speaksAloud(core.options.settings()) && core.phase === 'speaking') leaveConversation(core);
  if (core.phase === 'listening' && core.talk === 'none' && !wakeAllowed(core)) {
    leaveListening(core);
    cancelTimer(core, 'listen');
  }
  publish(core);
}

function lifecycleControls(core: Core): LifecycleControls {
  return {
    start: () => {
      startRuntime(core);
    },
    setVoiceProblem: (problem) => {
      core.hostProblem = problem;
      if (changeReason(core)) publish(core);
    },
    setMuted: (next) => {
      const { wakeByVoice } = core.options.settings();
      if (next) {
        stopListening(core);
        leaveForGood(core);
        if (wakeByVoice) core.options.changeSettings({ wakeByVoice: false });
      } else if (nothingKeepsTheMicrophoneOpen(core)) {
        core.options.changeSettings({ wakeByVoice: true });
      }
      publish(core);
    },
    stopSpeaking: () => {
      if (core.phase === 'speaking') leaveConversation(core);
      publish(core);
    },
    interruptRootTurn: () => {
      if (rootTurnRunning(core)) {
        dropQueuedRequests(core);
        interruptTurn(core);
        leaveConversation(core);
      } else if (core.phase === 'speaking') {
        leaveConversation(core);
      }
      publish(core);
    },
    settingsChanged: () => {
      followSettings(core);
    },
    yieldMicrophone: () => yieldMicrophone(core),
    takeMicrophone: (handOver) => {
      takeMicrophone(core, handOver);
    },
    status: () => statusOf(core),
    dispose: () => {
      for (const unsubscribe of core.subscriptions) unsubscribe();
      core.subscriptions.length = 0;
      for (const name of [...core.timers.keys()]) cancelTimer(core, name);
    },
  };
}

type TalkControls = Pick<AssistantRuntime, 'talk' | 'dictate' | 'announce'>;

function talkControls(core: Core): TalkControls {
  const { options } = core;
  return {
    talk: (action) => {
      const { outcome, capture } = talkFrom(core, action);
      publish(core);
      if (capture !== null) send(core, capture);
      return outcome;
    },
    dictate: (action, target) => {
      const outcome = dictateFrom(core, { action, target });
      publish(core);
      if (outcome === 'accepted') send(core, { kind: 'talk', action });
      return outcome;
    },
    announce: (text, voice) => {
      if (speechBlocked(core)) return 'unavailable';
      if (!speaksAloud(options.settings())) return 'voice_off';
      const speechId = options.newId();
      core.announcements.add(speechId);
      speak(core, { speechId, text, ...(voice === undefined ? {} : { voiceId: voice }) });
      if (core.phase === 'idle') core.phase = 'speaking';
      publish(core);
      return 'spoken';
    },
  };
}

function pendingRequestDue(core: Core): boolean {
  const { pendingRequest } = core;
  return (
    pendingRequest !== null &&
    Date.parse(pendingRequest.sendsAt) <= core.options.clock.now().getTime()
  );
}

function followProjectConversation(core: Core, conversation: ProjectConversation | null): void {
  if (conversation !== null && core.projectConversation === null) {
    send(core, { kind: 'ask_microphone' });
  }
  const answered = waitsInItsTerminal(core) && conversation?.waitingInTerminal !== true;
  core.projectConversation = conversation;
  if (conversation?.canType !== true) dropPendingRequest(core);
  if (answered && pendingRequestDue(core)) sendPendingRequest(core);
}

type ConversationControls = Omit<AssistantRuntime, keyof LifecycleControls | keyof TalkControls>;

function conversationControls(core: Core): ConversationControls {
  return {
    setHandedOver: (terminalId) => {
      if (terminalId !== null) leaveConversation(core);
      core.handedOverTo = terminalId;
      if (terminalId === null) core.terminalPermissionMode = null;
      publish(core);
    },
    setTerminalPermissionMode: (mode) => {
      const followed = core.handedOverTo !== null || core.projectConversation !== null;
      core.terminalPermissionMode = followed ? mode : null;
      publish(core);
    },
    holdRequest: (text) => {
      holdRequest(core, { text, id: core.options.newId() });
      publish(core);
    },
    setProjectConversation: (conversation) => {
      followProjectConversation(core, conversation);
      if (conversation === null && core.handedOverTo === null) core.terminalPermissionMode = null;
      publish(core);
    },
    setWindow: (next) => {
      core.windowState = next;
      publish(core);
    },
    settlePendingRequest: (action) => {
      if (core.pendingRequest === null) return false;
      if (action === 'send') sendPendingRequest(core);
      else dropPendingRequest(core);
      publish(core);
      return true;
    },
    setConversationTitle: (title) => {
      core.conversationTitle = title;
      publish(core);
    },
  };
}

export function createAssistantRuntime(options: AssistantRuntimeOptions): AssistantRuntime {
  const core = createCore(options);
  return { ...lifecycleControls(core), ...talkControls(core), ...conversationControls(core) };
}
