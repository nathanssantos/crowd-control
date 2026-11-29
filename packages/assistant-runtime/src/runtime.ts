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
import { dropsPendingRequest, interruptionOf } from './phrases.ts';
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
export const VOLUME_STEP = 0.2;
const VOLUME_STEPS = 100;

export type TalkOutcome = 'accepted' | 'muted' | 'unavailable' | 'handed_over';
export type AnnounceOutcome = 'spoken' | 'voice_off' | 'muted' | 'unavailable';
export type WriteOutcome = 'sent' | 'unavailable';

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
  announce: (text: string, voice?: string) => AnnounceOutcome;
  write: (text: string) => WriteOutcome;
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

export function createAssistantRuntime(options: AssistantRuntimeOptions): AssistantRuntime {
  const { voice, brain, clock, settings } = options;
  const assistantId = options.assistantId ?? ROOT_ASSISTANT_ID;
  let reason = unavailableReasonOf(voice, brain);
  let hostProblem: VoiceProblem | null = null;
  let microphoneProblem: MicrophoneProblem | null = null;
  let reportedProblem: MicrophoneProblem | null = null;
  let phase: Phase = 'idle';
  let muted = false;
  let takenBy: string | null = null;
  let talk: Talk = 'none';
  let conversation: Conversation = 'asleep';
  let conversationTitle: string | null = null;
  let beforeSpeech: Phase | null = null;
  let continuable: Continuable | null = null;
  let continuing = false;
  const announcements = new Set<string>();
  let pressedAt = 0;
  let ducked = false;
  let microphoneOpen = false;
  let outsideHours = false;
  let turn: Turn | null = null;
  let publishedStatus = '';
  let wakeSent = '';
  let microphoneSent = '';
  let volumeSent: number | null = null;
  let dictation: Dictation | null = null;
  let awaitingDictation: string | null = null;
  let handedOverTo: string | null = null;
  let terminalPermissionMode: string | null = null;
  let projectConversation: ProjectConversation | null = null;
  let wokeByVoice = settings().wakeByVoice;
  let pendingRequest: PendingRequest | null = null;
  let windowState: AssistantStatus['window'] = NO_WINDOW;
  const timers = new Map<string, () => void>();
  const subscriptions: (() => void)[] = [];

  const speechBlocked = () => reason !== null && !MICROPHONE_REASONS.has(reason);

  const send = (command: VoiceCommand) => {
    voice?.send(command);
  };

  const speak = (speechId: string, text: string, voiceId?: string) => {
    const current = settings();
    send({
      kind: 'speak',
      speechId,
      text,
      voice: voiceId ?? current.voice,
      rate: current.speechRate,
    });
  };

  const cancelTimer = (name: string) => {
    timers.get(name)?.();
    timers.delete(name);
  };

  const arm = (name: string, delayMs: number, task: () => void) => {
    cancelTimer(name);
    timers.set(
      name,
      clock.after(delayMs, () => {
        timers.delete(name);
        task();
        publish();
      }),
    );
  };

  const wakeAllowed = () =>
    reason === null && !muted && settings().wakeByVoice && takenBy === null && !outsideHours;

  const syncWake = () => {
    const enabled = wakeAllowed();
    const phrases = wakePhrasesOf(settings());
    const signature = JSON.stringify([enabled, phrases]);
    if (signature === wakeSent) return;
    wakeSent = signature;
    send({ kind: 'wake_by_voice', enabled, phrases });
  };

  const syncMicrophone = () => {
    const inConversation =
      (phase === 'thinking' || phase === 'speaking' || phase === 'waiting') && takenBy === null;
    const wanted =
      reason === null &&
      !muted &&
      (talk !== 'none' ||
        dictation !== null ||
        inConversation ||
        conversation === 'open' ||
        wakeAllowed());
    const glossary = dictation?.glossary ?? [];
    const signature = JSON.stringify(wanted ? glossary : null);
    microphoneOpen = wanted;
    if (signature === microphoneSent) return;
    microphoneSent = signature;
    send(wanted ? { kind: 'open_microphone', glossary } : { kind: 'close_microphone' });
  };

  const syncVolume = () => {
    const { speechVolume } = settings();
    if (speechVolume === volumeSent) return;
    volumeSent = speechVolume;
    send({ kind: 'volume', volume: speechVolume });
  };

  const status = (): AssistantStatus => ({
    assistantId,
    conversation,
    conversationTitle,
    model: settings().model,
    effort: settings().effort,
    state:
      reason !== null && (speechBlocked() || phase === 'idle')
        ? 'unavailable'
        : muted
          ? 'muted'
          : phase,
    reason,
    muted,
    microphoneOpen,
    microphoneTakenBy: takenBy,
    outsideListeningHours: outsideHours,
    ducked,
    talk,
    dictatingFor: dictation?.sessionId ?? null,
    handedOverTo,
    autonomy: settings().autonomy,
    terminalPermissionMode,
    projectConversation,
    pendingRequest,
    window: windowState,
  });

  function publish(): void {
    syncWake();
    syncMicrophone();
    syncVolume();
    const current = status();
    const signature = JSON.stringify(current);
    if (signature === publishedStatus) return;
    publishedStatus = signature;
    options.onStatus(current);
  }

  const unduck = () => {
    cancelTimer('noise');
    if (!ducked) return;
    ducked = false;
    send({ kind: 'duck', ducked: false });
  };

  const showTurn = (change: Partial<AssistantCaption>) => {
    if (turn === null) return;
    turn.caption = { ...turn.caption, ...change };
    if (turn.caption.text === '' && turn.caption.outcome === 'open') return;
    const signature = JSON.stringify(turn.caption);
    if (signature === turn.published) return;
    turn.published = signature;
    options.onCaption(turn.caption);
  };

  const silenceTurn = () => {
    unduck();
    if (turn === null) return;
    const speaking = turn.pending.length > 0;
    turn.pending = [];
    if (speaking) send({ kind: 'stop_speaking' });
    if (speaking || !turn.done) showTurn({ cut: true });
    if (turn.done) turn = null;
  };

  function changeReason(): boolean {
    const next = unavailableReasonOf(voice, brain) ?? hostProblem ?? microphoneProblem;
    if (next === reason) return false;
    if (next !== null && MICROPHONE_REASONS.has(next)) {
      talk = 'none';
      cancelTimer('listen');
      cancelTimer('transcription');
      if (phase === 'listening') phase = 'idle';
      dictation = null;
      awaitingDictation = null;
    } else if (next !== null) {
      leaveConversation();
      fallAsleep({ tone: false });
      dictation = null;
      awaitingDictation = null;
    }
    reason = next;
    return true;
  }

  const windowSeconds = () => {
    const current = settings();
    if (pendingRequest === null) return current.conversationIdleSeconds;
    const pendingSeconds = Math.ceil(current.projectRequestDelayMs / MS_PER_SECOND);
    return Math.max(
      current.conversationIdleSeconds,
      pendingSeconds + PENDING_WINDOW_MARGIN_SECONDS,
    );
  };

  const armConversationTimer = () => {
    arm('conversation', windowSeconds() * MS_PER_SECOND, () => {
      if (timers.has('request_text')) {
        armConversationTimer();
        return;
      }
      fallAsleep({ tone: true });
    });
  };

  const armWindow = () => {
    if (conversation !== 'open') return;
    armConversationTimer();
    send({
      kind: 'follow_up',
      seconds: windowSeconds(),
      ...(phase === 'waiting' ? { endOfSpeechMs: QUICK_ANSWER_END_OF_SPEECH_MS } : {}),
    });
  };

  const openConversation = () => {
    conversation = 'open';
    armWindow();
  };

  function fallAsleep(options: { tone: boolean }) {
    if (conversation !== 'open') return;
    conversation = 'asleep';
    cancelTimer('conversation');
    send({ kind: 'follow_up', seconds: null });
    if (phase === 'listening' && talk === 'none') phase = 'idle';
    if (options.tone && speaksAloud(settings())) send({ kind: 'tone', tone: 'asleep' });
  }

  const healthReported = (problem: MicrophoneProblem | null) => {
    reportedProblem = problem;
    if (problem === microphoneProblem) {
      cancelTimer('health');
      return;
    }
    if (timers.has('health')) return;
    arm('health', HEALTH_SETTLE_MS, () => {
      microphoneProblem = reportedProblem;
      changeReason();
    });
  };

  const personAddressesIt = (overlapsAssistant: boolean) =>
    !overlapsAssistant &&
    phase !== 'speaking' &&
    phase !== 'thinking' &&
    reason === null &&
    !muted &&
    dictation === null &&
    awaitingDictation === null &&
    (talk !== 'none' || conversation === 'open' || phase === 'listening' || phase === 'waiting');

  function backFromSpeech() {
    cancelTimer('heard_nothing');
    const before = beforeSpeech;
    beforeSpeech = null;
    if (before === null || phase !== 'listening' || talk !== 'none') return;
    if (before === 'thinking') {
      backToTheTurn();
      return;
    }
    phase = before === 'waiting' ? 'waiting' : 'idle';
  }

  function backToTheTurn() {
    continuing = false;
    if (turn === null) {
      phase = 'idle';
      return;
    }
    phase = 'thinking';
    if (turn.held !== '' && voiceOn() && !turn.caption.cut) {
      const speechId = options.newId();
      turn.pending.push({ speechId, length: turn.held.length });
      speak(speechId, turn.held);
      turn.held = '';
      phase = 'speaking';
      return;
    }
    if (turn.done && turn.pending.length === 0) finishTurn();
  }

  function continuableNow(): boolean {
    if (continuable === null || turn?.id !== continuable.turnId) return false;
    if (turn.acted) return false;
    if (!voiceOn() && turn.caption.text !== '') return false;
    return clock.now().getTime() - continuable.endedAt <= CONTINUE_WINDOW_MS;
  }

  const leaveConversation = () => {
    silenceTurn();
    phase = 'idle';
    talk = 'none';
    cancelTimer('listen');
    cancelTimer('transcription');
  };

  const interruptTurn = () => {
    if (turn === null) return;
    const open = turn;
    silenceTurn();
    if (!open.done) {
      brain?.interrupt(open.id);
      turn = open;
      showTurn({ outcome: 'canceled' });
    }
    turn = null;
  };

  const giveWayToANewRequest = () => {
    if (projectConversation === null) {
      interruptTurn();
      return;
    }
    if (turn === null) return;
    const open = turn;
    silenceTurn();
    turn = open;
    if (!open.done) showTurn({ cut: true });
    turn = null;
  };

  const finishTurn = () => {
    if (turn === null) return;
    const finished = turn;
    const foreground = phase === 'thinking' || phase === 'speaking';
    const waits = turn.waitsForYou && !turn.caption.cut;
    turn = null;
    unduck();
    if (foreground) phase = waits ? 'waiting' : 'idle';
    if (speaksAloud(settings()) && finished.listensAfter) armWindow();
  };

  const speechAlreadyEnded = () => {
    if (turn === null || !turn.done || turn.pending.length === 0) return;
    turn.pending = [];
    showTurn({ voiced: turn.caption.text.length });
    finishTurn();
  };

  const openTurn = (id: string, listensAfter = true) => {
    turn = {
      id,
      published: '',
      caption: {
        id,
        assistantId,
        role: 'assistant',
        text: '',
        at: clock.now().toISOString(),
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
    };
    phase = 'thinking';
  };

  const startTurn = (text: string) => {
    const id = options.newId();
    const current = settings();
    openTurn(id);
    brain?.send({
      turnId: id,
      text,
      name: current.name,
      model: current.model,
      persona: options.persona(),
    });
  };

  const voiceOn = () => speaksAloud(settings()) && !muted;

  const waitsInItsTerminal = () => projectConversation?.waitingInTerminal === true;

  const holdsSpokenRequests = () =>
    projectConversation?.canType === true &&
    (settings().projectRequestDelayMs > 0 || waitsInItsTerminal());

  const personLine = (id: string, text: string, outcome: AssistantCaption['outcome']) => {
    options.onCaption({
      id,
      assistantId,
      role: 'person',
      text,
      at: clock.now().toISOString(),
      voiced: 0,
      cut: false,
      outcome,
    });
  };

  const holdRequest = (text: string, id: string) => {
    const delayMs = settings().projectRequestDelayMs;
    pendingRequest = {
      id: pendingRequest?.id ?? id,
      text,
      sendsAt: new Date(clock.now().getTime() + delayMs).toISOString(),
    };
    if (phase === 'listening') phase = 'idle';
    armWindow();
    arm('pending_request', delayMs, sendPendingRequest);
  };

  function sendPendingRequest(): void {
    if (pendingRequest === null || waitsInItsTerminal()) return;
    const sent = pendingRequest;
    pendingRequest = null;
    cancelTimer('pending_request');
    personLine(sent.id, sent.text, 'done');
    giveWayToANewRequest();
    cancelTimer('conversation');
    startTurn(sent.text);
    if (!speaksAloud(settings())) armWindow();
  }

  const dropPendingRequest = () => {
    if (pendingRequest === null) return;
    const dropped = pendingRequest;
    pendingRequest = null;
    cancelTimer('pending_request');
    personLine(dropped.id, dropped.text, 'canceled');
  };

  const changeVolume = (step: number) => {
    const current = settings();
    const speechVolume =
      Math.round(Math.min(1, Math.max(0, current.speechVolume + step)) * VOLUME_STEPS) /
      VOLUME_STEPS;
    options.changeSettings(
      speechVolume > 0
        ? { speechVolume, voiceOn: true }
        : { speechVolume, voiceOn: current.voiceOn },
    );
  };

  const listenUntilQuiet = () => {
    arm('listen', LISTEN_TIMEOUT_MS, () => {
      if (phase !== 'listening' || talk === 'hold') return;
      phase = 'idle';
      talk = 'none';
    });
  };

  const beginListening = (mode: Talk) => {
    if (turn !== null) silenceTurn();
    cancelTimer('transcription');
    phase = 'listening';
    talk = mode;
  };

  const endListening = () => {
    talk = 'none';
    cancelTimer('listen');
    arm('transcription', TRANSCRIPTION_GRACE_MS, () => {
      if (phase === 'listening' && talk === 'none') phase = 'idle';
    });
  };

  const refreshHours = () => {
    outsideHours = !withinListeningHours(settings().listeningHours, clock.now());
  };

  const watchHours = () => {
    arm('hours', HOURS_CHECK_MS, () => {
      refreshHours();
      watchHours();
    });
  };

  const deliverDictation = (text: string, id: string): boolean => {
    const sessionId = dictation?.sessionId ?? awaitingDictation;
    if (sessionId === null) return false;
    if (text.trim() !== '') {
      dictation = null;
      awaitingDictation = null;
      cancelTimer('dictation');
      options.onDictation({ sessionId, utteranceId: id, text });
    }
    return true;
  };

  const onUtterance = (text: string, id: string, at: string, overlapsOwnVoice: boolean) => {
    cancelTimer('heard_nothing');
    const before = beforeSpeech;
    beforeSpeech = null;
    const joining = continuing ? continuable : null;
    continuing = false;
    const ignored = () => {
      if (before !== null && phase === 'listening' && talk === 'none') {
        if (before === 'thinking') backToTheTurn();
        else phase = before === 'waiting' ? 'waiting' : 'idle';
      }
    };
    if (deliverDictation(text, id)) return;
    const listeningOpen = conversation === 'open' && phase !== 'speaking' && talk === 'none';
    if (listeningOpen && overlapsOwnVoice) {
      ignored();
      return;
    }
    const addressed = phase !== 'idle' || talk !== 'none' || conversation === 'open';
    if (!addressed || reason !== null || muted) return;
    const current = settings();
    const kind = interruptionOf(text, {
      wakePhrases: wakePhrasesOf(current),
      stopPhrases: current.stopPhrases,
      closingPhrases: current.closingPhrases,
    });
    if (kind === 'noise') {
      unduck();
      ignored();
      return;
    }
    if (!overlapsOwnVoice) speechAlreadyEnded();
    cancelTimer('noise');
    cancelTimer('listen');
    cancelTimer('transcription');
    if (pendingRequest !== null && dropsPendingRequest(text, wakePhrasesOf(current))) {
      talk = 'none';
      if (phase === 'listening') phase = 'idle';
      dropPendingRequest();
      armWindow();
      return;
    }
    if (kind === 'request' && (pendingRequest !== null || holdsSpokenRequests())) {
      talk = 'none';
      continuable = null;
      holdRequest(text, id);
      return;
    }
    const joined =
      kind === 'request' && joining !== null && turn?.id === joining.turnId && !turn.acted;
    const request = joined ? `${joining.text} ${text}` : text;
    const captionId = joined ? joining.captionId : id;
    const captionAt = joined ? joining.at : at;
    options.onCaption({
      id: captionId,
      assistantId,
      role: 'person',
      text: request,
      at: captionAt,
      voiced: 0,
      cut: false,
      outcome: 'done',
    });
    continuable = null;
    if (kind === 'wake' && phase === 'listening') {
      listenUntilQuiet();
      return;
    }
    talk = 'none';
    switch (kind) {
      case 'request':
        if (joined && turn !== null && turn.caption.text !== '') showTurn({ cut: true });
        giveWayToANewRequest();
        cancelTimer('conversation');
        startTurn(request);
        if (turn !== null && !overlapsOwnVoice) {
          continuable = {
            turnId: turn.id,
            text: request,
            captionId,
            at: captionAt,
            endedAt: clock.now().getTime(),
          };
        }
        if (!speaksAloud(current)) armWindow();
        return;
      case 'close':
        interruptTurn();
        leaveConversation();
        fallAsleep({ tone: true });
        return;
      case 'cancel':
        interruptTurn();
        leaveConversation();
        break;
      case 'quiet':
        options.changeSettings({ voiceOn: false });
        leaveConversation();
        break;
      case 'voice_back':
        options.changeSettings({ voiceOn: true });
        if (phase === 'listening' || phase === 'waiting') phase = 'idle';
        break;
      case 'louder':
      case 'softer':
        changeVolume(kind === 'louder' ? VOLUME_STEP : -VOLUME_STEP);
        if (phase === 'listening' || phase === 'waiting') phase = 'idle';
        break;
      default:
        leaveConversation();
    }
    armWindow();
  };

  const onVoice = (event: VoiceEvent) => {
    switch (event.kind) {
      case 'wake':
        refreshHours();
        if (!wakeAllowed()) return;
        if (turn !== null) silenceTurn();
        phase = 'listening';
        listenUntilQuiet();
        openConversation();
        if (event.requestFollows === true)
          arm('request_text', REQUEST_TEXT_WAIT_MS, () => undefined);
        break;
      case 'speech_started':
        cancelTimer('noise');
        if (!event.overlapsAssistant && phase === 'thinking' && continuableNow()) {
          beforeSpeech = 'thinking';
          continuing = true;
          phase = 'listening';
          cancelTimer('heard_nothing');
        } else if (personAddressesIt(event.overlapsAssistant)) {
          beforeSpeech ??= phase;
          phase = 'listening';
          cancelTimer('heard_nothing');
          cancelTimer('transcription');
        }
        if (!event.overlapsAssistant && phase !== 'speaking') cancelTimer('conversation');
        if (talk === 'tap') cancelTimer('listen');
        if ((phase === 'speaking' || event.overlapsAssistant) && !ducked && turn !== null) {
          ducked = true;
          send({ kind: 'duck', ducked: true });
        }
        break;
      case 'speech_ended':
        if (ducked) arm('noise', NOISE_GRACE_MS, unduck);
        if (talk === 'tap') listenUntilQuiet();
        if (turn === null && !timers.has('conversation')) armWindow();
        if (beforeSpeech !== null) arm('heard_nothing', HEARD_NOTHING_MS, backFromSpeech);
        break;
      case 'utterance_dropped':
        cancelTimer('request_text');
        backFromSpeech();
        break;
      case 'utterance':
        cancelTimer('request_text');
        if (options.takeUtterance?.(event.utterance) === true) break;
        onUtterance(
          event.utterance.text,
          event.utterance.id,
          event.utterance.capturedAt,
          event.utterance.overlapsAssistantSpeech,
        );
        break;
      case 'levels': {
        const { kind: _kind, ...levels } = event;
        options.onLevels(levels);
        return;
      }
      case 'spoken':
        onSpoken(event.speechId, event.completed);
        break;
      case 'microphone_taken':
        takenBy = event.by;
        fallAsleep({ tone: false });
        if (talk === 'none' && phase === 'listening') {
          phase = 'idle';
          cancelTimer('listen');
        }
        break;
      case 'microphone_released':
        takenBy = null;
        break;
      case 'microphone_health':
        healthReported(event.delivering ? null : PROBLEM_REASONS[event.problem ?? 'silent']);
        break;
      case 'push_to_talk':
        talkFrom(event.pressed ? 'press' : 'release');
        break;
    }
    publish();
  };

  const onSpoken = (speechId: string, completed: boolean) => {
    if (announcements.delete(speechId)) {
      if (announcements.size === 0 && turn === null && phase === 'speaking') phase = 'idle';
      return;
    }
    if (turn === null) return;
    const piece = turn.pending.find((each) => each.speechId === speechId);
    if (piece === undefined) return;
    turn.pending = turn.pending.filter((each) => each !== piece);
    if (completed) showTurn({ voiced: turn.caption.voiced + piece.length });
    if (turn.pending.length === 0 && turn.done) finishTurn();
  };

  const adoptsServiceTurn = (event: BrainEvent) =>
    event.kind === 'piece' &&
    (turn === null || turn.done) &&
    !speechBlocked() &&
    handedOverTo === null &&
    (phase === 'idle' || phase === 'waiting');

  const adoptStartedTurn = (event: Extract<BrainEvent, { kind: 'started' }>) => {
    if (speechBlocked() || turn?.id === event.turnId) return;
    if (turn !== null) silenceTurn();
    if (event.source === 'typed') {
      options.onCaption({
        id: `${event.turnId}-person`,
        assistantId,
        role: 'person',
        text: event.text,
        at: clock.now().toISOString(),
        voiced: 0,
        cut: false,
        outcome: 'done',
      });
    }
    openTurn(event.turnId, false);
  };

  const onBrain = (event: BrainEvent) => {
    if (event.kind === 'started') {
      adoptStartedTurn(event);
      publish();
      return;
    }
    if (turn?.id !== event.turnId && adoptsServiceTurn(event)) openTurn(event.turnId);
    if (turn?.id !== event.turnId) return;
    switch (event.kind) {
      case 'piece':
        showTurn({ text: turn.caption.text + event.text });
        if (continuing && phase === 'listening') {
          turn.held += event.text;
          break;
        }
        if (!turn.caption.cut && voiceOn() && (phase === 'thinking' || phase === 'speaking')) {
          const speechId = options.newId();
          turn.pending.push({ speechId, length: event.text.length });
          speak(speechId, event.text);
          phase = 'speaking';
        }
        break;
      case 'acted':
        turn.acted = true;
        break;
      case 'done':
        turn.done = true;
        turn.waitsForYou = event.waitsForYou;
        showTurn({ outcome: 'done' });
        if (turn.pending.length === 0 && !continuing) finishTurn();
        break;
      case 'failed': {
        const failed = turn;
        silenceTurn();
        turn = failed;
        showTurn({ outcome: 'failed' });
        turn = null;
        if (phase === 'thinking' || phase === 'speaking') phase = 'idle';
        break;
      }
    }
    publish();
  };

  const endDictation = (sessionId: string) => {
    dictation = null;
    awaitingDictation = sessionId;
    arm('dictation', TRANSCRIPTION_GRACE_MS, () => {
      awaitingDictation = null;
    });
  };

  function dictateFrom(action: TalkAction, target: DictationTarget): TalkOutcome {
    if (reason !== null) return 'unavailable';
    if (muted) return 'muted';
    const now = clock.now().getTime();
    const start = (mode: Dictation['mode']) => {
      if (phase === 'speaking') leaveConversation();
      cancelTimer('dictation');
      awaitingDictation = null;
      dictation = { ...target, mode, pressedAt: now };
    };
    if (action === 'press') {
      start('hold');
    } else if (action === 'release') {
      if (dictation?.mode !== 'hold') return 'accepted';
      if (now - dictation.pressedAt < TAP_MS) dictation = { ...dictation, mode: 'tap' };
      else endDictation(dictation.sessionId);
    } else if (dictation === null) {
      start('tap');
    } else {
      endDictation(dictation.sessionId);
    }
    return 'accepted';
  }

  function talkFrom(action: TalkAction): TalkOutcome {
    if (reason !== null) return 'unavailable';
    if (muted) return 'muted';
    const now = clock.now().getTime();
    if (action === 'press' || (action === 'tap' && talk === 'none')) {
      send({ kind: 'ask_microphone' });
    }
    if (action === 'press') {
      beginListening('hold');
      pressedAt = now;
      cancelTimer('listen');
      openConversation();
    } else if (action === 'release') {
      if (talk !== 'hold') return 'accepted';
      if (now - pressedAt < TAP_MS) {
        talk = 'tap';
        listenUntilQuiet();
      } else {
        endListening();
      }
    } else if (talk === 'none') {
      beginListening('tap');
      listenUntilQuiet();
      openConversation();
    } else {
      endListening();
    }
    return 'accepted';
  }

  return {
    start: () => {
      if (voice !== null) subscriptions.push(voice.listen(onVoice));
      if (brain !== null) subscriptions.push(brain.listen(onBrain));
      refreshHours();
      watchHours();
      publish();
    },
    talk: (action) => {
      const outcome = talkFrom(action);
      publish();
      if (outcome === 'accepted') send({ kind: 'talk', action });
      return outcome;
    },
    dictate: (action, target) => {
      const outcome = dictateFrom(action, target);
      publish();
      if (outcome === 'accepted') send({ kind: 'talk', action });
      return outcome;
    },
    setHandedOver: (terminalId) => {
      if (terminalId !== null) leaveConversation();
      handedOverTo = terminalId;
      if (terminalId === null) terminalPermissionMode = null;
      publish();
    },
    setTerminalPermissionMode: (mode) => {
      terminalPermissionMode = handedOverTo === null && projectConversation === null ? null : mode;
      publish();
    },
    holdRequest: (text) => {
      holdRequest(text, options.newId());
      publish();
    },
    setProjectConversation: (conversation) => {
      if (conversation !== null && projectConversation === null) send({ kind: 'ask_microphone' });
      const answered = waitsInItsTerminal() && conversation?.waitingInTerminal !== true;
      projectConversation = conversation;
      if (conversation?.canType !== true) dropPendingRequest();
      const due =
        pendingRequest !== null && Date.parse(pendingRequest.sendsAt) <= clock.now().getTime();
      if (answered && due) sendPendingRequest();
      if (conversation === null && handedOverTo === null) terminalPermissionMode = null;
      publish();
    },
    setWindow: (next) => {
      windowState = next;
      publish();
    },
    settlePendingRequest: (action) => {
      if (pendingRequest === null) return false;
      if (action === 'send') sendPendingRequest();
      else dropPendingRequest();
      publish();
      return true;
    },
    announce: (text, voice) => {
      if (speechBlocked()) return 'unavailable';
      if (muted) return 'muted';
      if (!speaksAloud(settings())) return 'voice_off';
      const speechId = options.newId();
      announcements.add(speechId);
      speak(speechId, text, voice);
      if (phase === 'idle') phase = 'speaking';
      publish();
      return 'spoken';
    },
    write: (text) => {
      if (speechBlocked()) return 'unavailable';
      continuable = null;
      continuing = false;
      const id = options.newId();
      options.onCaption({
        id,
        assistantId,
        role: 'person',
        text,
        at: clock.now().toISOString(),
        voiced: 0,
        cut: false,
        outcome: 'done',
      });
      talk = 'none';
      giveWayToANewRequest();
      cancelTimer('conversation');
      startTurn(text);
      if (!speaksAloud(settings())) armWindow();
      publish();
      return 'sent';
    },
    setConversationTitle: (title) => {
      conversationTitle = title;
      publish();
    },
    setVoiceProblem: (problem) => {
      hostProblem = problem;
      if (changeReason()) publish();
    },
    setMuted: (next) => {
      if (next === muted || reason !== null) return;
      if (next) {
        leaveConversation();
        fallAsleep({ tone: false });
        dictation = null;
        awaitingDictation = null;
      }
      muted = next;
      send({ kind: 'mute', muted: next });
      publish();
    },
    stopSpeaking: () => {
      if (phase === 'speaking') leaveConversation();
      publish();
    },
    settingsChanged: () => {
      const wakesByVoice = settings().wakeByVoice;
      if (wakesByVoice && !wokeByVoice) send({ kind: 'ask_microphone' });
      wokeByVoice = wakesByVoice;
      refreshHours();
      if (!speaksAloud(settings()) && phase === 'speaking') leaveConversation();
      if (phase === 'listening' && talk === 'none' && !wakeAllowed()) {
        phase = 'idle';
        cancelTimer('listen');
      }
      publish();
    },
    status,
    dispose: () => {
      for (const unsubscribe of subscriptions) unsubscribe();
      subscriptions.length = 0;
      for (const name of [...timers.keys()]) cancelTimer(name);
    },
  };
}
