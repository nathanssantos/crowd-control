import {
  type AssistantCaption,
  type AssistantSettings,
  type AssistantSpeech,
  type AssistantStatus,
  type TalkAction,
  type UnavailableReason,
  wakePhrasesOf,
} from '@crowd-control/protocol';
import { withinListeningHours } from './hours.ts';
import { interruptionOf } from './phrases.ts';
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

export const TAP_MS = 350;
export const LISTEN_TIMEOUT_MS = 1000 * 8; // 8 s
export const TRANSCRIPTION_GRACE_MS = 1000 * 5; // 5 s
export const NOISE_GRACE_MS = 800;
export const HOURS_CHECK_MS = 1000 * 60; // 1 min

export type TalkOutcome = 'accepted' | 'muted' | 'unavailable';

type Phase = 'idle' | 'listening' | 'thinking' | 'speaking' | 'waiting';
type Talk = AssistantStatus['talk'];

interface Piece {
  speechId: string;
  length: number;
}

interface Turn {
  id: string;
  caption: AssistantCaption;
  pending: Piece[];
  done: boolean;
  waitsForYou: boolean;
}

export interface AssistantRuntimeOptions {
  voice: VoicePipeline | null;
  brain: Brain | null;
  settings: () => AssistantSettings;
  persona: () => PersonaForTurn;
  clock: RuntimeClock;
  newId: () => string;
  onStatus: (status: AssistantStatus) => void;
  onCaption: (caption: AssistantCaption) => void;
  onLevels: (levels: { input: number; output: number }) => void;
  requestSpeech: (speech: AssistantSpeech) => void;
  takeUtterance?: (utterance: MicrophoneUtterance) => boolean;
}

export interface AssistantRuntime {
  start: () => void;
  talk: (action: TalkAction) => TalkOutcome;
  setMuted: (muted: boolean) => void;
  stopSpeaking: () => void;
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

export function createAssistantRuntime(options: AssistantRuntimeOptions): AssistantRuntime {
  const { voice, brain, clock, settings } = options;
  const reason = unavailableReasonOf(voice, brain);
  let phase: Phase = 'idle';
  let muted = false;
  let takenBy: string | null = null;
  let talk: Talk = 'none';
  let pressedAt = 0;
  let ducked = false;
  let microphoneOpen = false;
  let outsideHours = false;
  let turn: Turn | null = null;
  let publishedStatus = '';
  let wakeSent = '';
  const timers = new Map<string, () => void>();
  const subscriptions: (() => void)[] = [];

  const send = (command: VoiceCommand) => {
    voice?.send(command);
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
      reason === null && !muted && (talk !== 'none' || inConversation || wakeAllowed());
    if (wanted === microphoneOpen) return;
    microphoneOpen = wanted;
    send({ kind: wanted ? 'open_microphone' : 'close_microphone' });
  };

  const status = (): AssistantStatus => ({
    state: reason === null ? (muted ? 'muted' : phase) : 'unavailable',
    reason,
    muted,
    microphoneOpen,
    microphoneTakenBy: takenBy,
    outsideListeningHours: outsideHours,
    ducked,
    talk,
  });

  function publish(): void {
    syncWake();
    syncMicrophone();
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
    if (turn.caption.text !== '' || turn.caption.outcome !== 'open')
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

  const finishTurn = () => {
    if (turn === null) return;
    const foreground = phase === 'thinking' || phase === 'speaking';
    const waits = turn.waitsForYou && !turn.caption.cut;
    turn = null;
    unduck();
    if (foreground) phase = waits ? 'waiting' : 'idle';
  };

  const startTurn = (text: string) => {
    const id = options.newId();
    const current = settings();
    turn = {
      id,
      caption: {
        id,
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
    };
    phase = 'thinking';
    brain?.send({
      turnId: id,
      text,
      name: current.name,
      model: current.model,
      persona: options.persona(),
    });
  };

  const voiceOn = () => settings().speech === 'voice' && !muted;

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

  const onUtterance = (text: string, id: string, at: string) => {
    const addressed = phase !== 'idle' || talk !== 'none';
    if (!addressed || reason !== null || muted) return;
    const current = settings();
    const kind = interruptionOf(text, {
      wakePhrases: wakePhrasesOf(current),
      stopPhrases: current.stopPhrases,
    });
    if (kind === 'noise') {
      unduck();
      return;
    }
    cancelTimer('noise');
    cancelTimer('listen');
    cancelTimer('transcription');
    options.onCaption({ id, role: 'person', text, at, voiced: 0, cut: false, outcome: 'done' });
    if (kind === 'wake' && phase === 'listening') {
      listenUntilQuiet();
      return;
    }
    talk = 'none';
    switch (kind) {
      case 'request':
        interruptTurn();
        startTurn(text);
        return;
      case 'cancel':
        interruptTurn();
        leaveConversation();
        return;
      case 'quiet':
        options.requestSpeech('silent');
        leaveConversation();
        return;
      case 'voice_back':
        options.requestSpeech('voice');
        if (phase === 'listening' || phase === 'waiting') phase = 'idle';
        return;
      default:
        leaveConversation();
    }
  };

  const onVoice = (event: VoiceEvent) => {
    switch (event.kind) {
      case 'wake':
        refreshHours();
        if (!wakeAllowed()) return;
        if (turn !== null) silenceTurn();
        phase = 'listening';
        listenUntilQuiet();
        break;
      case 'speech_started':
        cancelTimer('noise');
        if (talk === 'tap') cancelTimer('listen');
        if ((phase === 'speaking' || event.overlapsAssistant) && !ducked && turn !== null) {
          ducked = true;
          send({ kind: 'duck', ducked: true });
        }
        break;
      case 'speech_ended':
        if (ducked) arm('noise', NOISE_GRACE_MS, unduck);
        if (talk === 'tap') listenUntilQuiet();
        break;
      case 'utterance':
        if (options.takeUtterance?.(event.utterance) === true) break;
        onUtterance(event.utterance.text, event.utterance.id, event.utterance.capturedAt);
        break;
      case 'levels':
        options.onLevels({ input: event.input, output: event.output });
        return;
      case 'spoken':
        onSpoken(event.speechId, event.completed);
        break;
      case 'microphone_taken':
        takenBy = event.by;
        if (talk === 'none' && phase === 'listening') {
          phase = 'idle';
          cancelTimer('listen');
        }
        break;
      case 'microphone_released':
        takenBy = null;
        break;
      case 'push_to_talk':
        talkFrom(event.pressed ? 'press' : 'release');
        break;
    }
    publish();
  };

  const onSpoken = (speechId: string, completed: boolean) => {
    if (turn === null) return;
    const piece = turn.pending.find((each) => each.speechId === speechId);
    if (piece === undefined) return;
    turn.pending = turn.pending.filter((each) => each !== piece);
    if (completed) showTurn({ voiced: turn.caption.voiced + piece.length });
    if (turn.pending.length === 0 && turn.done) finishTurn();
  };

  const onBrain = (event: BrainEvent) => {
    if (turn?.id !== event.turnId) return;
    switch (event.kind) {
      case 'piece':
        showTurn({ text: turn.caption.text + event.text });
        if (!turn.caption.cut && voiceOn() && (phase === 'thinking' || phase === 'speaking')) {
          const speechId = options.newId();
          turn.pending.push({ speechId, length: event.text.length });
          send({ kind: 'speak', speechId, text: event.text, voice: settings().voice });
          phase = 'speaking';
        }
        break;
      case 'done':
        turn.done = true;
        turn.waitsForYou = event.waitsForYou;
        showTurn({ outcome: 'done' });
        if (turn.pending.length === 0) finishTurn();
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

  function talkFrom(action: TalkAction): TalkOutcome {
    if (reason !== null) return 'unavailable';
    if (muted) return 'muted';
    const now = clock.now().getTime();
    if (action === 'press') {
      beginListening('hold');
      pressedAt = now;
      cancelTimer('listen');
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
      return outcome;
    },
    setMuted: (next) => {
      if (next === muted || reason !== null) return;
      if (next) leaveConversation();
      muted = next;
      send({ kind: 'mute', muted: next });
      publish();
    },
    stopSpeaking: () => {
      if (phase === 'speaking') leaveConversation();
      publish();
    },
    settingsChanged: () => {
      refreshHours();
      if (settings().speech === 'silent' && phase === 'speaking') leaveConversation();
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
