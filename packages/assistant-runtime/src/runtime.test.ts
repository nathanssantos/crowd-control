import {
  type AssistantCaption,
  type AssistantSettings,
  type AssistantSettingsPatch,
  type AssistantStatus,
  DEFAULT_ASSISTANT_SETTINGS,
  LEVELS_BAND_COUNT,
  NO_WINDOW,
  type SoundLevels,
} from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import type {
  Brain,
  BrainDraft,
  BrainEvent,
  BrainTurn,
  MicrophoneUtterance,
  PersonaForTurn,
  PlaceOutcome,
  VoiceCommand,
  VoiceEvent,
  VoicePipeline,
} from './ports.ts';
import {
  CONTINUE_WINDOW_MS,
  createAssistantRuntime,
  type DictationHeard,
  HANG_UP_AUDIO_SLACK_MS,
  HEALTH_SETTLE_MS,
  HEARD_NOTHING_MS,
  HOURS_CHECK_MS,
  LISTEN_TIMEOUT_MS,
  REQUEST_TEXT_WAIT_MS,
  NOISE_GRACE_MS,
  QUICK_ANSWER_END_OF_SPEECH_MS,
  TAP_MS,
  TRANSCRIPTION_GRACE_MS,
} from './runtime.ts';
import { createScriptedBrain, createScriptedVoice } from './scripted.ts';
import { manualClock, sequentialIds } from './testing.ts';

const NAME = 'Case';
const THINKING = 600;
const SAYING = 900;
const LONG = 1000 * 60; // 1 min

interface Rig {
  voice: VoicePipeline & { commands: () => VoiceCommand[] };
  emit: (event: VoiceEvent) => void;
}

function rawVoice(): Rig {
  const listeners = new Set<(event: VoiceEvent) => void>();
  const log: VoiceCommand[] = [];
  return {
    voice: {
      listen: (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      send: (command) => {
        log.push(command);
      },
      commands: () => [...log],
    },
    emit: (event) => {
      for (const listener of listeners) listener(event);
    },
  };
}

function spoken(text: string): VoiceEvent {
  return {
    kind: 'utterance',
    utterance: {
      id: 'u',
      text,
      capturedAt: '',
      source: 'microphone',
      overlapsAssistantSpeech: false,
    },
  };
}

function bench(
  overrides: Partial<AssistantSettings> = {},
  parts: {
    voice?: Rig | null;
    brain?: Brain | null;
    take?: (utterance: MicrophoneUtterance) => boolean;
  } = {},
) {
  const clock = manualClock();
  let settings: AssistantSettings = { ...DEFAULT_ASSISTANT_SETTINGS, name: NAME, ...overrides };
  let persona: PersonaForTurn = { prompt: 'Você é Case.', honesty: 90, humor: 75 };
  const scriptedVoice = createScriptedVoice({ clock, newId: sequentialIds('heard') });
  const voice = parts.voice === undefined ? scriptedVoice : (parts.voice?.voice ?? null);
  const brain = parts.brain === undefined ? createScriptedBrain({ clock }) : parts.brain;
  const statuses: AssistantStatus[] = [];
  const captions = new Map<string, AssistantCaption>();
  const publishedCaptions: AssistantCaption[] = [];
  const levels: SoundLevels[] = [];
  const changes: AssistantSettingsPatch[] = [];
  const dictated: DictationHeard[] = [];
  const runtime = createAssistantRuntime({
    voice,
    brain,
    settings: () => settings,
    persona: () => persona,
    clock,
    newId: sequentialIds('turn'),
    onStatus: (status) => statuses.push(status),
    onCaption: (caption) => {
      captions.set(caption.id, caption);
      publishedCaptions.push(caption);
    },
    onLevels: (frame) => levels.push(frame),
    ...(parts.take === undefined ? {} : { takeUtterance: parts.take }),
    changeSettings: (patch) => {
      changes.push(patch);
      settings = { ...settings, ...patch };
      runtime.settingsChanged();
    },
    onDictation: (heard) => dictated.push(heard),
  });
  runtime.start();
  const commands = () => (parts.voice ? parts.voice.voice.commands() : scriptedVoice.commands());
  return {
    clock,
    runtime,
    voice: scriptedVoice,
    statuses,
    levels,
    changes,
    dictated,
    state: () => runtime.status().state,
    commands,
    kinds: () => commands().map((command) => command.kind),
    captions: () => [...captions.values()],
    publishedCaptions: () => [...publishedCaptions],
    said: () => [...captions.values()].filter((caption) => caption.role === 'assistant'),
    heard: () =>
      [...captions.values()]
        .filter((caption) => caption.role === 'person')
        .map((caption) => caption.text),
    change: (patch: Partial<AssistantSettings>) => {
      settings = { ...settings, ...patch };
      runtime.settingsChanged();
    },
    persona: (next: PersonaForTurn) => {
      persona = next;
    },
    say: (text: string, durationMs = SAYING) => {
      const answer = scriptedVoice.simulate({ kind: 'say', text, durationMs });
      clock.advance(durationMs);
      return answer.heard;
    },
  };
}

type Bench = ReturnType<typeof bench>;

function manualBrain() {
  const listeners = new Set<(event: BrainEvent) => void>();
  const sent: BrainTurn[] = [];
  const interrupted: string[] = [];
  const brain: Brain = {
    listen: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    send: (turn) => sent.push(turn),
    interrupt: (turnId) => interrupted.push(turnId),
  };
  return {
    brain,
    sent,
    interrupted,
    emit: (event: BrainEvent) => {
      for (const listener of listeners) listener(event);
    },
    last: () => sent.at(-1)?.turnId ?? '',
  };
}

let heardCount = 0;
function heard(text: string): VoiceEvent {
  heardCount += 1;
  return {
    kind: 'utterance',
    utterance: {
      id: `heard-${String(heardCount)}`,
      text,
      capturedAt: '',
      source: 'microphone',
      overlapsAssistantSpeech: false,
    },
  };
}

function heardAt(text: string, capturedAt: Date): VoiceEvent {
  heardCount += 1;
  return {
    kind: 'utterance',
    utterance: {
      id: `heard-${String(heardCount)}`,
      text,
      capturedAt: capturedAt.toISOString(),
      source: 'microphone',
      overlapsAssistantSpeech: false,
    },
  };
}

function askAndHearTheStory(rig: Bench) {
  rig.runtime.talk('tap');
  rig.say('conta uma história');
  rig.clock.advance(THINKING);
  expect(rig.state()).toBe('speaking');
}

describe('when the assistant cannot run', () => {
  it('without a voice pipeline it is unavailable, with the reason, and talking is refused', () => {
    const rig = bench({}, { voice: null });
    expect(rig.runtime.status()).toMatchObject({
      state: 'unavailable',
      reason: 'no_voice_pipeline',
    });
    expect(rig.runtime.talk('tap')).toBe('unavailable');
  });

  it('without a brain it is unavailable too, and the microphone never opens', () => {
    const rig = bench({ wakeByVoice: true }, { voice: rawVoice(), brain: null });
    expect(rig.runtime.status()).toMatchObject({ state: 'unavailable', reason: 'no_brain' });
    expect(rig.kinds()).not.toContain('open_microphone');
  });

  it('a voice that is still starting or failed is unavailable with its reason, and comes back when fixed', () => {
    const rig = bench({ wakeByVoice: true });
    rig.runtime.setVoiceProblem('voice_starting');
    expect(rig.runtime.status()).toMatchObject({ state: 'unavailable', reason: 'voice_starting' });
    expect(rig.runtime.talk('tap')).toBe('unavailable');
    expect(rig.commands().at(-1)).toEqual({ kind: 'close_microphone' });
    rig.runtime.setVoiceProblem(null);
    expect(rig.runtime.status()).toMatchObject({
      state: 'idle',
      reason: null,
      microphoneOpen: true,
    });
  });

  it('a voice problem that comes in the middle of an answer ends the turn', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.runtime.setVoiceProblem('voice_start_failed');
    rig.runtime.setVoiceProblem('voice_start_failed');
    expect(rig.state()).toBe('unavailable');
    expect(rig.kinds()).toContain('stop_speaking');
    expect(rig.statuses.filter((status) => status.reason === 'voice_start_failed')).toHaveLength(1);
  });

  it('a microphone that delivers no audio is unavailable with its reason, never listening', () => {
    const raw = rawVoice();
    const rig = bench({}, { voice: raw });
    rig.runtime.talk('press');
    expect(rig.state()).toBe('listening');
    raw.emit({ kind: 'microphone_health', delivering: false });
    rig.clock.advance(HEALTH_SETTLE_MS);
    expect(rig.runtime.status()).toMatchObject({
      state: 'unavailable',
      reason: 'microphone_silent',
      talk: 'none',
    });
    expect(rig.runtime.talk('tap')).toBe('unavailable');
    expect(rig.statuses.at(-1)?.reason).toBe('microphone_silent');
    raw.emit({ kind: 'microphone_health', delivering: true });
    rig.clock.advance(HEALTH_SETTLE_MS);
    expect(rig.runtime.status()).toMatchObject({ state: 'idle', reason: null });
  });

  it('a missing microphone permission is its own reason, and clears when the microphone delivers', () => {
    const raw = rawVoice();
    const rig = bench({}, { voice: raw });
    raw.emit({ kind: 'microphone_health', delivering: false, problem: 'permission' });
    rig.clock.advance(HEALTH_SETTLE_MS);
    expect(rig.runtime.status()).toMatchObject({
      state: 'unavailable',
      reason: 'microphone_permission',
    });
    raw.emit({ kind: 'microphone_health', delivering: true });
    rig.clock.advance(HEALTH_SETTLE_MS);
    expect(rig.runtime.status().reason).toBeNull();
  });

  it('a health that flaps faster than it settles publishes no status at all', () => {
    const raw = rawVoice();
    const rig = bench({}, { voice: raw });
    const before = rig.statuses.length;
    for (let report = 0; report < 1000; report += 1) {
      raw.emit({ kind: 'microphone_health', delivering: report % 2 === 1 });
    }
    rig.clock.advance(HEALTH_SETTLE_MS * 2);
    expect(rig.statuses.length - before).toBe(0);
    raw.emit({ kind: 'microphone_health', delivering: false });
    raw.emit({ kind: 'microphone_health', delivering: false });
    rig.clock.advance(HEALTH_SETTLE_MS);
    expect(rig.statuses.length - before).toBe(1);
    expect(rig.statuses.at(-1)?.reason).toBe('microphone_silent');
  });

  it('a problem of the host wins over a silent microphone, and the silence shows once it clears', () => {
    const raw = rawVoice();
    const rig = bench({}, { voice: raw });
    raw.emit({ kind: 'microphone_health', delivering: false });
    rig.clock.advance(HEALTH_SETTLE_MS);
    rig.runtime.setVoiceProblem('voice_start_failed');
    expect(rig.runtime.status().reason).toBe('voice_start_failed');
    rig.runtime.setVoiceProblem(null);
    expect(rig.runtime.status().reason).toBe('microphone_silent');
  });

  it('without a brain, a voice that recovers still leaves it unavailable for the brain', () => {
    const rig = bench({}, { voice: rawVoice(), brain: null });
    rig.runtime.setVoiceProblem(null);
    expect(rig.runtime.status().reason).toBe('no_brain');
  });
});

const CALL_SILENCE_MS = DEFAULT_ASSISTANT_SETTINGS.conversationIdleSeconds * 1000;

function talkCommands(rig: Bench) {
  return rig
    .commands()
    .filter((command) => command.kind === 'talk' || command.kind === 'cancel_hold');
}

function openFollowUps(commands: VoiceCommand[]) {
  return commands.filter((command) => command.kind === 'follow_up' && command.seconds !== null);
}

describe('the call button', () => {
  it('a tap turns the call on: the conversation and the microphone open, and what is said is answered aloud', () => {
    const rig = bench();
    expect(rig.runtime.talk('tap')).toBe('accepted');
    expect(rig.runtime.status()).toMatchObject({
      state: 'idle',
      conversation: 'open',
      microphoneOpen: true,
      muted: false,
      talk: 'none',
    });
    expect(rig.say('oi')).toBe(true);
    expect(rig.heard()).toEqual(['oi']);
    rig.clock.advance(THINKING);
    expect(rig.state()).toBe('speaking');
    expect(rig.commands()).toContainEqual({
      kind: 'speak',
      speechId: 'turn-2',
      text: 'Ouvi: oi.',
      voice: 'pm_alex',
      rate: 1,
    });
    rig.clock.advance(LONG / 10);
    expect(rig.say('e agora')).toBe(true);
    expect(rig.heard()).toEqual(['oi', 'e agora']);
  });

  it('a tap during a call hangs up, and with wake listening off the pipeline gets the closed microphone', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.runtime.talk('tap');
    expect(rig.runtime.status()).toMatchObject({
      conversation: 'asleep',
      microphoneOpen: false,
      muted: true,
    });
    expect(rig.commands().slice(-2)).toEqual([
      { kind: 'follow_up', seconds: null, keepCapturedSpeech: true },
      { kind: 'close_microphone' },
    ]);
    expect(rig.say('oi')).toBe(false);
  });

  it('what the person is still saying when the call is hung up is answered, with the microphone closed', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.voice.simulate({ kind: 'say', text: 'abre o painel', durationMs: 3000 });
    rig.clock.advance(1000);
    rig.runtime.talk('tap');
    expect(rig.heard()).toEqual(['abre o painel']);
    expect(rig.runtime.status()).toMatchObject({
      conversation: 'asleep',
      microphoneOpen: false,
      muted: true,
    });
    rig.clock.advance(THINKING);
    expect(rig.commands()).toContainEqual(
      expect.objectContaining({ kind: 'speak', text: 'Ouvi: abre o painel.' }),
    );
    rig.clock.advance(LONG);
    expect(rig.runtime.status()).toMatchObject({ conversation: 'asleep', microphoneOpen: false });
    expect(rig.say('mais uma')).toBe(false);
  });

  it('a transcript that arrives after the hang-up is sent on when its speech was captured before it', () => {
    const voice = rawVoice();
    const manual = manualBrain();
    const rig = bench({}, { voice, brain: manual.brain });
    rig.runtime.talk('tap');
    voice.emit({
      kind: 'speech_started',
      at: rig.clock.now().toISOString(),
      overlapsAssistant: false,
    });
    rig.clock.advance(800);
    const endOfSpeech = rig.clock.now();
    rig.runtime.talk('tap');
    rig.clock.advance(4000);
    voice.emit(heardAt('manda o relatório', endOfSpeech));
    expect(manual.sent.map((turn) => turn.text)).toEqual(['manda o relatório']);
    expect(rig.heard()).toEqual(['manda o relatório']);
    expect(rig.runtime.status()).toMatchObject({ conversation: 'asleep', microphoneOpen: false });
  });

  it('speech captured after the hang-up is never taken, even with the microphone open for the wake phrase', () => {
    const voice = rawVoice();
    const manual = manualBrain();
    const rig = bench({ wakeByVoice: true }, { voice, brain: manual.brain });
    rig.runtime.talk('tap');
    const hungUpAt = rig.clock.now().getTime();
    rig.runtime.talk('tap');
    expect(rig.runtime.status()).toMatchObject({ conversation: 'asleep', microphoneOpen: true });
    rig.clock.advance(3000);
    voice.emit(heardAt('vamos almoçar', new Date(hungUpAt + HANG_UP_AUDIO_SLACK_MS + 1)));
    expect(manual.sent).toEqual([]);
    expect(rig.heard()).toEqual([]);
  });

  it('muting right after the hang-up drops what was still being transcribed', () => {
    const voice = rawVoice();
    const manual = manualBrain();
    const rig = bench({}, { voice, brain: manual.brain });
    rig.runtime.talk('tap');
    const endOfSpeech = rig.clock.now();
    rig.runtime.talk('tap');
    rig.runtime.setMuted(true);
    voice.emit(heardAt('manda o relatório', endOfSpeech));
    expect(manual.sent).toEqual([]);
    expect(rig.heard()).toEqual([]);
  });

  it('holding after a hang-up still speaks one phrase, and the microphone closes after', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.runtime.talk('tap');
    rig.clock.advance(LONG);
    rig.runtime.talk('press');
    rig.voice.simulate({ kind: 'say', text: 'oi', durationMs: 2000 });
    rig.clock.advance(TAP_MS + 100);
    rig.runtime.talk('release');
    expect(rig.heard()).toEqual(['oi']);
    expect(rig.runtime.status()).toMatchObject({
      state: 'thinking',
      conversation: 'asleep',
      microphoneOpen: false,
    });
    expect(rig.say('mais uma')).toBe(false);
  });

  it('a press released at once is a tap: it turns the call on and the pipeline drops its hold', () => {
    const rig = bench();
    rig.runtime.talk('press');
    rig.clock.advance(TAP_MS - 50);
    rig.runtime.talk('release');
    expect(rig.runtime.status()).toMatchObject({
      state: 'idle',
      talk: 'none',
      conversation: 'open',
      microphoneOpen: true,
    });
    expect(talkCommands(rig)).toEqual([{ kind: 'talk', action: 'press' }, { kind: 'cancel_hold' }]);
  });

  it('a press released at once during a call hangs up', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.runtime.talk('press');
    rig.runtime.talk('release');
    expect(rig.runtime.status()).toMatchObject({ conversation: 'asleep', microphoneOpen: false });
  });

  it('holding with no call speaks one phrase: the answer is spoken and the microphone closes after', () => {
    const rig = bench();
    rig.runtime.talk('press');
    rig.voice.simulate({ kind: 'say', text: 'oi', durationMs: 2000 });
    rig.clock.advance(TAP_MS + 100);
    expect(rig.runtime.status()).toMatchObject({
      state: 'listening',
      talk: 'hold',
      microphoneOpen: true,
    });
    rig.runtime.talk('release');
    expect(rig.heard()).toEqual(['oi']);
    expect(rig.runtime.status()).toMatchObject({
      state: 'thinking',
      talk: 'none',
      conversation: 'asleep',
      microphoneOpen: false,
    });
    rig.clock.advance(THINKING);
    expect(rig.state()).toBe('speaking');
    expect(rig.commands()).toContainEqual(
      expect.objectContaining({ kind: 'speak', text: 'Ouvi: oi.' }),
    );
    rig.clock.advance(LONG);
    expect(rig.runtime.status()).toMatchObject({ state: 'idle', microphoneOpen: false });
    expect(openFollowUps(rig.commands())).toEqual([]);
    expect(rig.say('mais uma')).toBe(false);
  });

  it('holding during a call speaks one phrase, and the call stays on', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.runtime.talk('press');
    rig.voice.simulate({ kind: 'say', text: 'oi', durationMs: 2000 });
    rig.clock.advance(TAP_MS + 100);
    rig.runtime.talk('release');
    expect(rig.heard()).toEqual(['oi']);
    rig.clock.advance(LONG / 10);
    expect(rig.runtime.status()).toMatchObject({ conversation: 'open', microphoneOpen: true });
    expect(rig.say('e agora')).toBe(true);
  });

  it('a hold that brings no phrase thinks, then closes the microphone after the wait for the transcription', () => {
    const rig = bench();
    rig.runtime.talk('press');
    rig.clock.advance(TAP_MS);
    rig.runtime.talk('release');
    expect(rig.runtime.status()).toMatchObject({ state: 'thinking', microphoneOpen: true });
    rig.clock.advance(TRANSCRIPTION_GRACE_MS);
    expect(rig.runtime.status()).toMatchObject({ state: 'idle', microphoneOpen: false });
  });

  it('a release without a press changes nothing', () => {
    const rig = bench();
    rig.runtime.talk('release');
    expect(rig.runtime.status()).toMatchObject({ state: 'idle', conversation: 'asleep' });
  });

  it('a held button keeps listening however long it is held', () => {
    const rig = bench();
    rig.runtime.talk('press');
    rig.clock.advance(LONG);
    expect(rig.state()).toBe('listening');
  });

  it('the push-to-talk key of the helper holds like the button, and a quick press of it turns the call on', () => {
    const rig = bench();
    rig.voice.simulate({ kind: 'key', pressed: true });
    expect(rig.runtime.status()).toMatchObject({ state: 'listening', talk: 'hold' });
    rig.voice.simulate({ kind: 'key', pressed: false });
    expect(rig.runtime.status()).toMatchObject({ talk: 'none', conversation: 'open' });
    expect(talkCommands(rig)).toEqual([{ kind: 'cancel_hold' }]);
  });

  it('the button tells the pipeline to open and close its hold, and a refused talk tells it nothing', () => {
    const rig = bench();
    rig.runtime.talk('press');
    rig.clock.advance(TAP_MS);
    rig.runtime.talk('release');
    expect(talkCommands(rig)).toEqual([
      { kind: 'talk', action: 'press' },
      { kind: 'talk', action: 'release' },
    ]);
    rig.runtime.setVoiceProblem('voice_starting');
    expect(rig.runtime.talk('tap')).toBe('unavailable');
    expect(rig.runtime.talk('press')).toBe('unavailable');
    expect(talkCommands(rig)).toHaveLength(2);
  });

  it('pressing while it speaks lowers the voice at once and silences it once held past a tap, and the rest of the answer goes to the caption', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.runtime.talk('press');
    expect(rig.commands()).toContainEqual({ kind: 'duck', ducked: true });
    expect(rig.kinds()).not.toContain('stop_speaking');
    rig.clock.advance(TAP_MS);
    expect(rig.kinds()).toContain('stop_speaking');
    expect(rig.state()).toBe('listening');
    rig.clock.advance(LONG);
    expect(rig.said()[0]).toMatchObject({ cut: true, outcome: 'done' });
    expect(rig.said()[0]?.text).toContain('O resto da história');
  });
});

describe('a held sentence waits for its transcript', () => {
  const LONG_HOLD_MS = 1000 * 42; // 42 s
  const SHORT_HOLD_MS = 1000 * 18; // 18 s
  const WHISPER_SECONDS_PER_SECOND_HELD = 0.15;
  const SPEECH_START_AFTER_PRESS_MS = 200;
  const LAST_VOICE_BEFORE_RELEASE_MS = 630;
  const SPEECH_END_REPORTED_AFTER_RELEASE_MS = 370;
  const DELAY = 3000;
  const REQUEST =
    'Pede para a frente ajustar a dica do botão de calar a voz e listar os outros textos da tela.';
  const PROJECT = {
    folder: '/dev/shop',
    sessionId: 'session-1',
    terminalId: 'terminal-1',
    origin: 'running' as const,
    title: 'Corrige o frete',
    canType: true,
  };

  function heldSentence(heldMs: number, { project = true }: { project?: boolean } = {}) {
    const raw = rawVoice();
    const thinker = manualBrain();
    const rig = bench({ projectRequestDelayMs: DELAY }, { voice: raw, brain: thinker.brain });
    if (project) rig.runtime.setProjectConversation(PROJECT);
    rig.runtime.talk('press');
    rig.clock.advance(SPEECH_START_AFTER_PRESS_MS);
    raw.emit({
      kind: 'speech_started',
      at: rig.clock.now().toISOString(),
      overlapsAssistant: false,
    });
    rig.clock.advance(heldMs - SPEECH_START_AFTER_PRESS_MS);
    rig.runtime.talk('release');
    const releasedAt = rig.clock.now().getTime();
    const statusesAtRelease = rig.statuses.length;
    rig.clock.advance(SPEECH_END_REPORTED_AFTER_RELEASE_MS);
    raw.emit({
      kind: 'speech_ended',
      at: new Date(releasedAt - LAST_VOICE_BEFORE_RELEASE_MS).toISOString(),
    });
    const transcriptionMs = heldMs * WHISPER_SECONDS_PER_SECOND_HELD;
    const waitForWhisper = () => {
      rig.clock.advance(releasedAt + transcriptionMs - rig.clock.now().getTime());
    };
    const transcribe = (text = REQUEST) => {
      raw.emit({
        kind: 'utterance',
        utterance: {
          id: 'held-1',
          text,
          capturedAt: new Date(releasedAt).toISOString(),
          source: 'microphone',
          overlapsAssistantSpeech: false,
        },
      });
    };
    const statesSinceRelease = () =>
      rig.statuses.slice(statusesAtRelease).map((status) => status.state);
    return { raw, thinker, rig, releasedAt, waitForWhisper, transcribe, statesSinceRelease };
  }

  it('a 42 s hold whose transcript takes 6 s shows the preview when it arrives, thinking until then', () => {
    const { rig, waitForWhisper, transcribe, statesSinceRelease } = heldSentence(LONG_HOLD_MS);
    waitForWhisper();
    expect(statesSinceRelease()).not.toContain('idle');
    expect(rig.state()).toBe('thinking');
    transcribe();
    expect(rig.state()).toBe('idle');
    expect(rig.runtime.status().pendingRequest).toMatchObject({ text: REQUEST });
  });

  it('on the root conversation, the same hold becomes the request', () => {
    const { rig, thinker, waitForWhisper, transcribe } = heldSentence(LONG_HOLD_MS, {
      project: false,
    });
    waitForWhisper();
    transcribe();
    expect(rig.heard()).toEqual([REQUEST]);
    expect(thinker.sent.map((turn) => turn.text)).toEqual([REQUEST]);
    expect(rig.state()).toBe('thinking');
  });

  it('an 18 s hold whose transcript comes before the speech detector goes quiet thinks, then shows the preview as before', () => {
    const { rig, waitForWhisper, transcribe, statesSinceRelease } = heldSentence(SHORT_HOLD_MS);
    waitForWhisper();
    transcribe();
    expect(rig.runtime.status().pendingRequest).toMatchObject({ text: REQUEST });
    expect(statesSinceRelease()).toEqual(['thinking', 'idle']);
  });

  it('a hold whose transcript never comes thinks as long as it was held, then rests', () => {
    const { rig, releasedAt } = heldSentence(LONG_HOLD_MS);
    rig.clock.advance(releasedAt + LONG_HOLD_MS - 1 - rig.clock.now().getTime());
    expect(rig.state()).toBe('thinking');
    rig.clock.advance(1);
    expect(rig.runtime.status()).toMatchObject({ state: 'idle', microphoneOpen: false });
  });

  it('a transcript that comes after the wait is a failed line with what was said, and nothing is sent', () => {
    const { rig, thinker, releasedAt, transcribe } = heldSentence(LONG_HOLD_MS, {
      project: false,
    });
    rig.clock.advance(releasedAt + LONG_HOLD_MS - rig.clock.now().getTime());
    transcribe();
    expect(rig.captions()).toEqual([
      expect.objectContaining({ id: 'held-1', role: 'person', text: REQUEST, outcome: 'failed' }),
    ]);
    expect(thinker.sent).toEqual([]);
    expect(rig.runtime.status()).toMatchObject({ state: 'idle', pendingRequest: null });
  });

  it('a transcript that comes while the voice is unavailable is a failed line with what was said', () => {
    const { rig, thinker, waitForWhisper, transcribe } = heldSentence(LONG_HOLD_MS);
    rig.runtime.setVoiceProblem('voice_starting');
    waitForWhisper();
    transcribe();
    expect(rig.captions()).toEqual([
      expect.objectContaining({ role: 'person', text: REQUEST, outcome: 'failed' }),
    ]);
    expect(thinker.sent).toEqual([]);
    expect(rig.runtime.status().pendingRequest).toBeNull();
  });

  it('a second hold released before the first transcript still has its own transcript kept, never dropped in silence', () => {
    const { rig, raw, transcribe } = heldSentence(LONG_HOLD_MS);
    rig.runtime.talk('press');
    rig.clock.advance(TAP_MS);
    rig.runtime.talk('release');
    transcribe();
    expect(rig.runtime.status().pendingRequest).toMatchObject({ text: REQUEST });
    raw.emit(heard('e também o texto do botão de parar'));
    expect(rig.captions()).toEqual([
      expect.objectContaining({ text: 'e também o texto do botão de parar', outcome: 'failed' }),
    ]);
  });

  it.each([
    { when: 'while the speech detector still counts the speech', afterWhisper: false },
    { when: 'after the speech detector went quiet', afterWhisper: true },
  ])('a hold the voice process drops $when rests at once, with no line', ({ afterWhisper }) => {
    const { rig, raw, waitForWhisper } = heldSentence(LONG_HOLD_MS);
    if (afterWhisper) waitForWhisper();
    expect(rig.state()).toBe('thinking');
    raw.emit({ kind: 'utterance_dropped', reason: 'transcription.failed' });
    expect(rig.runtime.status()).toMatchObject({ state: 'idle', microphoneOpen: false });
    expect(rig.captions()).toEqual([]);
  });
});

describe('the call ends by itself', () => {
  it('after the silence of the conversation the call ends with the tone', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.clock.advance(CALL_SILENCE_MS - 1);
    expect(rig.runtime.status().conversation).toBe('open');
    rig.clock.advance(1);
    expect(rig.runtime.status()).toMatchObject({ conversation: 'asleep', microphoneOpen: false });
    expect(rig.commands()).toContainEqual({ kind: 'tone', tone: 'asleep' });
  });

  it('a closing phrase ends the call and is never sent to the brain', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.say('tchau');
    expect(rig.runtime.status()).toMatchObject({ conversation: 'asleep', microphoneOpen: false });
    rig.clock.advance(LONG);
    expect(rig.said()).toEqual([]);
  });

  it('after the call ends, wake listening on keeps the microphone open only for the wake phrase', () => {
    const rig = bench({ wakeByVoice: true });
    rig.runtime.talk('tap');
    rig.clock.advance(CALL_SILENCE_MS);
    expect(rig.runtime.status()).toMatchObject({
      conversation: 'asleep',
      microphoneOpen: true,
      muted: false,
    });
    expect(rig.commands().findLast((command) => command.kind === 'wake_by_voice')).toMatchObject({
      enabled: true,
    });
    rig.say('vamos almoçar');
    expect(rig.heard()).toEqual([]);
  });

  it('after the call ends, wake listening off closes the microphone', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.say('tchau');
    expect(rig.runtime.status()).toMatchObject({ microphoneOpen: false, muted: true });
    expect(rig.commands().at(-1)).toEqual({ kind: 'close_microphone' });
  });
});

describe('wake listening', () => {
  it('on with no call, only the wake phrase is listened for and the conversation stays closed', () => {
    const rig = bench({ wakeByVoice: true });
    expect(rig.runtime.status()).toMatchObject({
      state: 'idle',
      conversation: 'asleep',
      microphoneOpen: true,
      muted: false,
    });
    rig.say('vamos almoçar');
    expect(rig.heard()).toEqual([]);
  });

  it('a recognized wake phrase turns the call on, and the call keeps hearing without the name', () => {
    const rig = bench({ wakeByVoice: true });
    rig.voice.simulate({ kind: 'wake' });
    expect(rig.runtime.status()).toMatchObject({ state: 'listening', conversation: 'open' });
    rig.say('qual é o placar');
    rig.clock.advance(LONG / 10);
    rig.say('e o tempo amanhã');
    expect(rig.heard()).toEqual(['qual é o placar', 'e o tempo amanhã']);
  });

  it('off with no call, the microphone is closed, the status says so, and the pipeline is never muted', () => {
    const rig = bench();
    expect(rig.runtime.status()).toMatchObject({
      state: 'idle',
      conversation: 'asleep',
      microphoneOpen: false,
      muted: true,
    });
    expect(rig.kinds()).not.toContain('open_microphone');
    expect(rig.commands()).toContainEqual({
      kind: 'wake_by_voice',
      enabled: false,
      phrases: ['ei Case', 'oi Case', 'ô Case'],
    });
    expect(rig.say('oi')).toBe(false);
    rig.runtime.talk('tap');
    rig.runtime.talk('tap');
    expect(rig.kinds()).not.toContain('mute');
  });

  it('a turn running with no call does not open the microphone', () => {
    const rig = bench();
    rig.runtime.talk('press');
    rig.voice.simulate({ kind: 'say', text: 'conta uma história', durationMs: 2000 });
    rig.clock.advance(TAP_MS + 100);
    rig.runtime.talk('release');
    expect(rig.state()).toBe('thinking');
    expect(rig.runtime.status().microphoneOpen).toBe(false);
    rig.clock.advance(THINKING);
    expect(rig.runtime.status()).toMatchObject({ state: 'speaking', microphoneOpen: false });
  });
});

describe('closing the microphone through mute', () => {
  it('muting turns wake listening off and hangs up; unmuting turns wake listening on', () => {
    const rig = bench({ wakeByVoice: true });
    rig.runtime.talk('tap');
    rig.runtime.setMuted(true);
    expect(rig.changes).toEqual([{ wakeByVoice: false }]);
    expect(rig.runtime.status()).toMatchObject({
      state: 'idle',
      conversation: 'asleep',
      muted: true,
      microphoneOpen: false,
    });
    expect(rig.voice.simulate({ kind: 'wake' }).heard).toBe(false);
    rig.runtime.setMuted(true);
    rig.runtime.setMuted(false);
    expect(rig.changes).toEqual([{ wakeByVoice: false }, { wakeByVoice: true }]);
    expect(rig.runtime.status()).toMatchObject({ muted: false, microphoneOpen: true });
    expect(rig.voice.simulate({ kind: 'wake' }).heard).toBe(true);
  });

  it('muting a call with wake listening off hangs up without touching the setting', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.runtime.setMuted(true);
    expect(rig.changes).toEqual([]);
    expect(rig.runtime.status()).toMatchObject({ conversation: 'asleep', muted: true });
  });

  it('muting while it speaks cuts the voice, and the rest goes to the caption', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.runtime.setMuted(true);
    expect(rig.kinds()).toContain('stop_speaking');
    rig.clock.advance(LONG);
    expect(rig.kinds().filter((kind) => kind === 'speak')).toHaveLength(1);
    expect(rig.said()[0]?.text).toContain('O resto da história');
    expect(rig.runtime.status()).toMatchObject({ state: 'idle', muted: true });
  });
});

describe('the call by voice', () => {
  it('on: the microphone listens for the phrases, with the name inside', () => {
    const rig = bench({ wakeByVoice: true });
    expect(rig.runtime.status().microphoneOpen).toBe(true);
    expect(rig.commands()).toContainEqual({
      kind: 'wake_by_voice',
      enabled: true,
      phrases: ['ei Case', 'oi Case', 'ô Case'],
    });
  });

  it('a wake starts listening, and the request that follows is answered', () => {
    const rig = bench({ wakeByVoice: true });
    expect(rig.voice.simulate({ kind: 'wake' }).heard).toBe(true);
    expect(rig.state()).toBe('listening');
    rig.say('qual o seu humor');
    rig.clock.advance(THINKING);
    expect(rig.said()[0]?.text).toBe('Humor em 75 por cento. Honestidade em 90 por cento.');
  });

  it('off: a wake does nothing, even when a pipeline reports one', () => {
    const rig = bench();
    expect(rig.voice.simulate({ kind: 'wake' }).heard).toBe(false);
    const raw = rawVoice();
    const other = bench({}, { voice: raw });
    raw.emit({ kind: 'wake', phrase: 'ei Case', at: '' });
    expect(rig.state()).toBe('idle');
    expect(other.state()).toBe('idle');
  });

  it('talk without a wake, with the microphone open in the background, is not for the assistant', () => {
    const raw = rawVoice();
    const rig = bench({ wakeByVoice: true }, { voice: raw });
    raw.emit(spoken('vamos almoçar'));
    expect(rig.heard()).toEqual([]);
    expect(rig.state()).toBe('idle');
  });

  it('a request said with the wake is still heard when its transcription takes longer than the conversation window', () => {
    const raw = rawVoice();
    const rig = bench({ wakeByVoice: true, conversationIdleSeconds: 5 }, { voice: raw });
    raw.emit({ kind: 'wake', phrase: 'ei Case', at: '', requestFollows: true });
    rig.clock.advance(1000 * 7);
    expect(rig.runtime.status().conversation).toBe('open');
    raw.emit(spoken('abre o relatório'));
    expect(rig.heard()).toEqual(['abre o relatório']);
    expect(rig.state()).toBe('thinking');
  });

  it('a transcription that never comes after the wake lets the conversation sleep after the bound', () => {
    const raw = rawVoice();
    const rig = bench({ wakeByVoice: true, conversationIdleSeconds: 5 }, { voice: raw });
    raw.emit({ kind: 'wake', phrase: 'ei Case', at: '', requestFollows: true });
    rig.clock.advance(REQUEST_TEXT_WAIT_MS + 1000 * 5);
    expect(rig.runtime.status().conversation).toBe('asleep');
  });

  it('a wake with nothing said after it goes back to idle', () => {
    const rig = bench({ wakeByVoice: true });
    rig.voice.simulate({ kind: 'wake' });
    rig.clock.advance(LISTEN_TIMEOUT_MS);
    expect(rig.state()).toBe('idle');
    expect(rig.runtime.status().microphoneOpen).toBe(true);
  });

  it('the phrase said again while listening keeps it listening', () => {
    const rig = bench({ wakeByVoice: true });
    rig.voice.simulate({ kind: 'wake' });
    rig.say('ô Case');
    expect(rig.state()).toBe('listening');
  });

  it('renaming changes the phrases the pipeline listens for', () => {
    const rig = bench({ wakeByVoice: true });
    rig.change({ name: 'Plex' });
    expect(rig.commands().at(-1)).toEqual({
      kind: 'wake_by_voice',
      enabled: true,
      phrases: ['ei Plex', 'oi Plex', 'ô Plex'],
    });
  });

  it('turning it off while it listens after a wake ends the listening at once', () => {
    const rig = bench({ wakeByVoice: true });
    rig.voice.simulate({ kind: 'wake' });
    rig.change({ wakeByVoice: false });
    expect(rig.runtime.status()).toMatchObject({ state: 'idle', conversation: 'open' });
  });

  it('turning it off keeps a push that is listening', () => {
    const rig = bench({ wakeByVoice: true });
    rig.runtime.talk('press');
    rig.change({ wakeByVoice: false });
    expect(rig.runtime.status()).toMatchObject({ state: 'listening', microphoneOpen: true });
  });

  it('turning it off closes the microphone', () => {
    const rig = bench({ wakeByVoice: true });
    rig.change({ wakeByVoice: false });
    expect(rig.runtime.status().microphoneOpen).toBe(false);
  });
});

describe('another process on the microphone', () => {
  it('stops the listening until it lets go', () => {
    const rig = bench({ wakeByVoice: true });
    rig.voice.simulate({ kind: 'wake' });
    rig.voice.simulate({ kind: 'microphone_taken', by: 'Google Chrome' });
    expect(rig.runtime.status()).toMatchObject({
      state: 'idle',
      microphoneOpen: false,
      microphoneTakenBy: 'Google Chrome',
    });
    expect(rig.voice.simulate({ kind: 'wake' }).heard).toBe(false);
    rig.voice.simulate({ kind: 'microphone_released' });
    expect(rig.runtime.status()).toMatchObject({ microphoneOpen: true, microphoneTakenBy: null });
  });

  it('a wake reported while another process holds the microphone does nothing', () => {
    const raw = rawVoice();
    const rig = bench({ wakeByVoice: true }, { voice: raw });
    raw.emit({ kind: 'microphone_taken', by: 'Teams' });
    raw.emit({ kind: 'wake', phrase: 'ei Case', at: '' });
    expect(rig.state()).toBe('idle');
  });

  it('push-to-talk still opens the microphone: the person asked for it', () => {
    const rig = bench();
    rig.voice.simulate({ kind: 'microphone_taken', by: 'Code' });
    rig.runtime.talk('press');
    expect(rig.runtime.status()).toMatchObject({ state: 'listening', microphoneOpen: true });
  });

  it('a held button keeps listening when another process takes the microphone', () => {
    const rig = bench();
    rig.runtime.talk('press');
    rig.voice.simulate({ kind: 'microphone_taken', by: 'Code' });
    expect(rig.state()).toBe('listening');
  });
});

describe('the hours of listening', () => {
  const OUTSIDE = { enabled: true, start: '20:00', end: '21:00', days: [0, 1, 2, 3, 4, 5, 6] };

  it('outside the hours it does not wake, and the background microphone stays closed', () => {
    const rig = bench({ wakeByVoice: true, listeningHours: OUTSIDE });
    expect(rig.runtime.status()).toMatchObject({
      outsideListeningHours: true,
      microphoneOpen: false,
    });
    const raw = rawVoice();
    const other = bench({ wakeByVoice: true, listeningHours: OUTSIDE }, { voice: raw });
    raw.emit({ kind: 'wake', phrase: 'ei Case', at: '' });
    expect(other.state()).toBe('idle');
  });

  it('push-to-talk works outside the hours', () => {
    const rig = bench({ wakeByVoice: true, listeningHours: OUTSIDE });
    expect(rig.runtime.talk('press')).toBe('accepted');
    expect(rig.state()).toBe('listening');
  });

  it('when the hours begin, the background listening comes back by itself', () => {
    const rig = bench({
      wakeByVoice: true,
      listeningHours: { ...OUTSIDE, start: '10:01', end: '11:00' },
    });
    expect(rig.runtime.status().microphoneOpen).toBe(false);
    rig.clock.advance(HOURS_CHECK_MS);
    expect(rig.runtime.status()).toMatchObject({
      outsideListeningHours: false,
      microphoneOpen: true,
    });
  });

  it('with the rule off, the hours do not matter', () => {
    const rig = bench({ wakeByVoice: true, listeningHours: { ...OUTSIDE, enabled: false } });
    expect(rig.runtime.status().microphoneOpen).toBe(true);
  });
});

describe('being told to stop', () => {
  it("the person's speech ducks the voice at once", () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.voice.simulate({ kind: 'say', text: 'para', durationMs: 500 });
    expect(rig.commands().at(-1)).toEqual({ kind: 'duck', ducked: true });
    expect(rig.runtime.status().ducked).toBe(true);
  });

  it('"para" mid-turn stops the voice, the rest goes to the caption, the work goes on shown as thinking, and the word reaches the brain when the turn ends', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.say('para', 500);
    expect(rig.kinds()).toContain('stop_speaking');
    expect(rig.runtime.status()).toMatchObject({ state: 'thinking', ducked: false });
    expect(rig.heard()).toEqual(['conta uma história', 'para']);
    rig.clock.advance(LONG);
    expect(rig.state()).toBe('idle');
    const answer = rig.said()[0];
    expect(answer).toMatchObject({ cut: true, outcome: 'done', voiced: 0 });
    expect(answer?.text).toContain('O resto da história ficava escrito na tela');
    expect(rig.said()[1]?.text).toBe('Ouvi: para.');
  });

  it('the stop phrases are matched with accents and case folded: the voice stops and the turn still shows as thinking', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.say('SILENCIO!', 300);
    expect(rig.kinds()).toContain('stop_speaking');
    expect(rig.state()).toBe('thinking');
  });

  it('a wake phrase said over the voice stops it too, and the turn still shows as thinking until it ends', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.say('Ei, Case', 300);
    expect(rig.state()).toBe('thinking');
    expect(rig.kinds()).toContain('stop_speaking');
    rig.clock.advance(LONG);
    expect(rig.state()).toBe('idle');
  });

  it('a wake by voice while it speaks stops the voice and listens', () => {
    const rig = bench({ wakeByVoice: true });
    askAndHearTheStory(rig);
    rig.voice.simulate({ kind: 'wake' });
    expect(rig.state()).toBe('listening');
    expect(rig.kinds()).toContain('stop_speaking');
  });

  it('"cancela" mid-turn stops the voice and reaches the brain as a message, without interrupting the work, which shows as thinking', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.say('cancela', 300);
    expect(rig.state()).toBe('thinking');
    rig.clock.advance(LONG);
    expect(rig.state()).toBe('idle');
    const answer = rig.said()[0];
    expect(answer).toMatchObject({ outcome: 'done', cut: true });
    expect(answer?.text).toContain('O resto da história');
    expect(rig.said()[1]?.text).toBe('Ouvi: cancela.');
  });

  it('"fica quieto" turns the silent mode on: the next answer is only on the screen', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.say('fica quieto', 300);
    expect(rig.changes).toEqual([{ voiceOn: false }]);
    const spokenBeforeTheSilence = rig.kinds().filter((kind) => kind === 'speak').length;
    rig.say('oi');
    rig.clock.advance(LONG);
    expect(rig.said().at(-1)).toMatchObject({ text: 'Ouvi: oi.', voiced: 0, outcome: 'done' });
    expect(rig.kinds().filter((kind) => kind === 'speak')).toHaveLength(spokenBeforeTheSilence);
    expect(rig.statuses.map((status) => status.state)).toContain('thinking');
    expect(rig.state()).toBe('idle');
  });

  it('asking for the voice back turns the silent mode off', () => {
    const rig = bench({ voiceOn: false });
    rig.runtime.talk('tap');
    rig.say('pode falar');
    expect(rig.changes).toEqual([{ voiceOn: true }]);
    expect(rig.state()).toBe('idle');
  });

  it('noise lets the voice come back, and the answer goes on', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.voice.simulate({ kind: 'noise', durationMs: 200 });
    rig.clock.advance(200);
    expect(rig.runtime.status().ducked).toBe(true);
    rig.clock.advance(NOISE_GRACE_MS);
    expect(rig.runtime.status()).toMatchObject({ state: 'speaking', ducked: false });
    expect(rig.commands().at(-1)).toEqual({ kind: 'duck', ducked: false });
  });

  it('a transcription with nothing in it is noise too', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.say('…', 200);
    expect(rig.runtime.status()).toMatchObject({ state: 'speaking', ducked: false });
    expect(rig.heard()).toEqual(['conta uma história']);
  });

  it('a new request over the voice stops the voice, waits for the turn to end and then goes to the brain', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.say('qual o seu humor', 300);
    expect(rig.said()[0]).toMatchObject({ outcome: 'open', cut: true });
    expect(rig.state()).toBe('thinking');
    rig.clock.advance(LONG);
    expect(rig.said()[0]).toMatchObject({ outcome: 'done', cut: true });
    expect(rig.said()[1]?.text).toContain('Humor em 75');
  });

  it('"para" while it still thinks keeps the answer on the screen only', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.say('oi');
    rig.say('para', 300);
    rig.clock.advance(LONG);
    expect(rig.said()[0]).toMatchObject({ text: 'Ouvi: oi.', cut: true, voiced: 0 });
    expect(rig.commands()).not.toContainEqual(
      expect.objectContaining({ kind: 'speak', text: 'Ouvi: oi.' }),
    );
  });

  it('the stop button silences it the same way, and the turn shows as thinking until it ends, then rests', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.runtime.stopSpeaking();
    expect(rig.state()).toBe('thinking');
    rig.clock.advance(LONG);
    expect(rig.said()[0]).toMatchObject({ cut: true });
    expect(rig.state()).toBe('idle');
  });

  it('stopping the last piece, after the brain is done, cuts it and goes idle', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.say('oi');
    rig.clock.advance(THINKING + 300);
    expect(rig.state()).toBe('speaking');
    rig.runtime.stopSpeaking();
    expect(rig.state()).toBe('idle');
    expect(rig.said()[0]).toMatchObject({ text: 'Ouvi: oi.', cut: true, voiced: 0 });
  });

  it('the stop button does nothing when it is not speaking', () => {
    const rig = bench();
    rig.runtime.talk('press');
    rig.runtime.stopSpeaking();
    expect(rig.state()).toBe('listening');
  });

  it('switching to silent mode in the settings while it speaks cuts the voice, and the turn shows as thinking until it ends', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.change({ voiceOn: false });
    expect(rig.state()).toBe('thinking');
    expect(rig.kinds()).toContain('stop_speaking');
    rig.clock.advance(LONG);
    expect(rig.state()).toBe('idle');
  });

  it('a stop phrase removed from the settings no longer stops it: it waits as a request', () => {
    const rig = bench({ stopPhrases: ['chega'] });
    askAndHearTheStory(rig);
    rig.say('para', 300);
    expect(rig.captions()).toContainEqual(
      expect.objectContaining({ role: 'person', text: 'para', outcome: 'open' }),
    );
    expect(rig.said()[0]?.outcome).not.toBe('canceled');
    expect(rig.state()).toBe('thinking');
  });
});

describe('the answers of the brain', () => {
  it('a turn carries the persona of that moment', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.say('qual o seu humor');
    rig.clock.advance(LONG);
    rig.persona({ prompt: 'Você é Case.', honesty: 95, humor: 60 });
    rig.runtime.talk('tap');
    rig.say('e agora, qual o humor');
    rig.clock.advance(LONG);
    expect(rig.said().map((caption) => caption.text)).toEqual([
      'Humor em 75 por cento. Honestidade em 90 por cento.',
      'Humor em 60 por cento. Honestidade em 95 por cento.',
    ]);
  });

  it('a failure shows in the caption and returns to idle', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.say('simula uma falha');
    rig.clock.advance(THINKING);
    expect(rig.said()).toEqual([expect.objectContaining({ outcome: 'failed', text: '' })]);
    expect(rig.state()).toBe('idle');
  });

  it('an answer that asks something waits for the person, and the call hears the answer', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.say('me faz uma pergunta');
    rig.clock.advance(LONG / 10);
    expect(rig.state()).toBe('waiting');
    expect(rig.runtime.status().microphoneOpen).toBe(true);
    rig.say('pode');
    expect(rig.state()).toBe('thinking');
  });

  it('a stop phrase while it waits ends the conversation', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.say('me faz uma pergunta');
    rig.clock.advance(LONG / 10);
    rig.say('chega');
    expect(rig.state()).toBe('idle');
  });

  it('asking for the voice back while it waits leaves the wait', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.say('me faz uma pergunta');
    rig.clock.advance(LONG / 10);
    rig.say('pode falar');
    expect(rig.state()).toBe('idle');
  });

  it('an answer cut before it asked does not wait', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.say('me faz uma pergunta');
    rig.say('para');
    rig.clock.advance(LONG);
    expect(rig.state()).toBe('idle');
  });

  it('"cancela" with nothing running only ends the conversation', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.say('cancela');
    expect(rig.state()).toBe('idle');
    expect(rig.said()).toEqual([]);
  });

  it('pieces of a turn that was replaced are ignored', () => {
    const raw = rawVoice();
    const listeners: ((event: Parameters<Parameters<Brain['listen']>[0]>[0]) => void)[] = [];
    const brain: Brain = {
      listen: (listener) => {
        listeners.push(listener);
        return () => undefined;
      },
      send: () => undefined,
      interrupt: () => undefined,
    };
    const rig = bench({}, { voice: raw, brain });
    rig.runtime.talk('tap');
    raw.emit(spoken('oi'));
    for (const listener of listeners) listener({ kind: 'piece', turnId: 'old', text: 'x' });
    raw.emit({ kind: 'spoken', speechId: 'nothing', completed: true });
    expect(rig.said()).toEqual([]);
    expect(rig.state()).toBe('thinking');
  });

  it('a spoken report for a piece it does not know changes nothing', () => {
    const raw = rawVoice();
    const rig = bench({}, { voice: raw });
    raw.emit({ kind: 'spoken', speechId: 'nothing', completed: true });
    rig.runtime.talk('tap');
    raw.emit(spoken('oi'));
    rig.clock.advance(THINKING);
    raw.emit({ kind: 'spoken', speechId: 'nothing', completed: true });
    expect(rig.state()).toBe('speaking');
  });
});

describe('where a phrase goes', () => {
  it('a phrase another destination takes, like the microphone of a session, never reaches the assistant', () => {
    const taken: string[] = [];
    const rig = bench(
      {},
      {
        take: (utterance) => {
          taken.push(utterance.text);
          return utterance.text.startsWith('digita');
        },
      },
    );
    rig.runtime.talk('tap');
    rig.say('digita isso na sessão');
    expect(taken).toEqual(['digita isso na sessão']);
    expect(rig.heard()).toEqual([]);
    rig.say('oi');
    expect(rig.heard()).toEqual(['oi']);
  });
});

describe('a turn the service starts', () => {
  function serviceBrain() {
    const listeners: ((event: BrainEvent) => void)[] = [];
    const brain: Brain = {
      listen: (listener) => {
        listeners.push(listener);
        return () => undefined;
      },
      send: () => undefined,
      interrupt: () => undefined,
    };
    const emit = (event: BrainEvent) => {
      for (const listener of listeners) listener(event);
    };
    return { brain, emit };
  }

  it('after a click approves an item, the answer the service asks for is spoken and captioned', () => {
    const { brain, emit } = serviceBrain();
    const rig = bench({}, { brain });
    emit({ kind: 'piece', turnId: 'service-1', text: 'Mesclei a revisão.' });
    expect(rig.state()).toBe('speaking');
    expect(rig.said()).toEqual([
      expect.objectContaining({ id: 'service-1', text: 'Mesclei a revisão.' }),
    ]);
    emit({ kind: 'done', turnId: 'service-1', waitsForYou: false });
    rig.clock.advance(LONG);
    expect(rig.state()).toBe('idle');
  });

  it('never takes over a conversation under way, nor one handed over to Claude Code', () => {
    const { brain, emit } = serviceBrain();
    const rig = bench({}, { brain });
    rig.runtime.talk('press');
    emit({ kind: 'piece', turnId: 'service-1', text: 'x' });
    expect(rig.said()).toEqual([]);
    rig.runtime.talk('release');
    rig.runtime.setHandedOver('t');
    emit({ kind: 'piece', turnId: 'service-2', text: 'y' });
    expect(rig.said()).toEqual([]);
  });

  it('the end of a turn it does not know changes nothing', () => {
    const { brain, emit } = serviceBrain();
    const rig = bench({}, { brain });
    emit({ kind: 'done', turnId: 'nobody', waitsForYou: true });
    expect(rig.state()).toBe('idle');
  });
});

describe('the levels and the lifetime', () => {
  it('the sound levels reach the listener and never the status', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.clock.advance(100);
    expect(rig.levels.length).toBeGreaterThan(0);
    expect(rig.levels.at(-1)?.inputBands).toHaveLength(LEVELS_BAND_COUNT);
    expect(rig.levels.at(-1)?.outputBands).toHaveLength(LEVELS_BAND_COUNT);
    const statusesBefore = rig.statuses.length;
    rig.clock.advance(1000);
    expect(rig.statuses).toHaveLength(statusesBefore);
  });

  it('a levels reading reaches the listener whole, with every field the voice gave', () => {
    const raw = rawVoice();
    const rig = bench({}, { voice: raw });
    const reading = { input: 0.3, output: 0.4, inputBands: [0.1, 0.2] };
    raw.emit({ kind: 'levels', ...reading });
    expect(rig.levels.at(-1)).toEqual(reading);
  });

  it('a status is published only when it changes', () => {
    const rig = bench();
    const count = rig.statuses.length;
    rig.runtime.settingsChanged();
    rig.runtime.stopSpeaking();
    expect(rig.statuses).toHaveLength(count);
  });

  it('the status carries the mode of acting, and a new status goes out when it changes', () => {
    const rig = bench();
    expect(rig.runtime.status().autonomy).toBe('auto');
    rig.change({ autonomy: 'manual' });
    expect(rig.statuses.at(-1)?.autonomy).toBe('manual');
  });

  it('the status carries the model and the effort in use', () => {
    const rig = bench({ model: 'sonnet', effort: null });
    expect(rig.runtime.status()).toMatchObject({ model: 'sonnet', effort: null });
    rig.change({ model: 'opus', effort: 'high' });
    expect(rig.statuses.at(-1)).toMatchObject({ model: 'opus', effort: 'high' });
  });

  it('after dispose, nothing from the pipeline reaches it', () => {
    const raw = rawVoice();
    const rig = bench({}, { voice: raw });
    rig.runtime.dispose();
    raw.emit({ kind: 'push_to_talk', pressed: true });
    expect(rig.state()).toBe('idle');
  });
});

describe('the voice and its volume', () => {
  it('with the voice off, nothing reaches the speech engine and the answer is only text', () => {
    const rig = bench({ voiceOn: false });
    rig.runtime.talk('tap');
    rig.say('oi');
    rig.clock.advance(LONG);
    expect(rig.kinds()).not.toContain('speak');
    expect(rig.said()[0]).toMatchObject({ text: 'Ouvi: oi.', voiced: 0, outcome: 'done' });
  });

  it('volume zero is the same as the voice off', () => {
    const rig = bench({ speechVolume: 0 });
    rig.runtime.talk('tap');
    rig.say('oi');
    rig.clock.advance(LONG);
    expect(rig.kinds()).not.toContain('speak');
  });

  it('the volume goes to the pipeline at the start and on every change', () => {
    const rig = bench({ speechVolume: 0.6 });
    expect(rig.commands()).toContainEqual({ kind: 'volume', volume: 0.6 });
    rig.change({ speechVolume: 0.3 });
    expect(rig.commands().at(-1)).toEqual({ kind: 'volume', volume: 0.3 });
    const count = rig.commands().length;
    rig.change({ name: 'Plex' });
    expect(rig.commands().filter((command) => command.kind === 'volume')).toHaveLength(2);
    expect(rig.commands().length).toBeGreaterThanOrEqual(count);
  });

  it('"fala mais baixo" and "fala mais alto" change the volume a step, with no authorization', () => {
    const rig = bench({ speechVolume: 0.6 });
    rig.runtime.talk('tap');
    rig.say('fala mais baixo');
    expect(rig.changes.at(-1)).toEqual({ speechVolume: 0.4, voiceOn: true });
    rig.say('ei Case, fala mais alto');
    expect(rig.changes.at(-1)?.speechVolume).toBeCloseTo(0.6);
    expect(rig.state()).toBe('idle');
  });

  it('the volume stops at zero and at the top, and coming up from zero turns the voice on', () => {
    const rig = bench({ speechVolume: 0.1, voiceOn: false });
    rig.runtime.talk('tap');
    rig.say('mais baixo');
    expect(rig.changes.at(-1)).toEqual({ speechVolume: 0, voiceOn: false });
    rig.say('mais alto');
    expect(rig.changes.at(-1)).toEqual({ speechVolume: 0.2, voiceOn: true });
    const loud = bench({ speechVolume: 0.95 });
    loud.runtime.talk('tap');
    loud.say('aumenta o volume');
    expect(loud.changes.at(-1)).toEqual({ speechVolume: 1, voiceOn: true });
  });

  it('turning the voice off while it speaks cuts the voice, and the turn shows as thinking until it ends', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.change({ speechVolume: 0 });
    expect(rig.state()).toBe('thinking');
    expect(rig.kinds()).toContain('stop_speaking');
    rig.clock.advance(LONG);
    expect(rig.state()).toBe('idle');
  });
});

describe('dictation into a session', () => {
  const TARGET = { sessionId: 's1', glossary: ['loja', 'workflow-loop'] };

  it('opens the microphone with the glossary of the session, and the phrase goes to the session', () => {
    const rig = bench();
    expect(rig.runtime.dictate('tap', TARGET)).toBe('accepted');
    const sent = rig.commands();
    expect(sent.slice(-2)).toEqual([
      { kind: 'open_microphone', glossary: TARGET.glossary },
      { kind: 'talk', action: 'tap' },
    ]);
    expect(rig.runtime.status()).toMatchObject({ dictatingFor: 's1', state: 'idle' });
    rig.say('roda o workflow-loop');
    expect(rig.dictated).toEqual([
      { sessionId: 's1', utteranceId: 'heard-1', text: 'roda o workflow-loop' },
    ]);
    expect(rig.captions()).toEqual([]);
    expect(rig.runtime.status()).toMatchObject({ dictatingFor: null, microphoneOpen: false });
  });

  it('a held key dictates while held, and the release sends what was said', () => {
    const rig = bench();
    rig.runtime.dictate('press', TARGET);
    rig.voice.simulate({ kind: 'say', text: 'corrige o total', durationMs: 3000 });
    rig.clock.advance(TAP_MS + 100);
    rig.runtime.dictate('release', TARGET);
    expect(rig.dictated.map((heard) => heard.text)).toEqual(['corrige o total']);
  });

  it('a quick release keeps dictating as a tap, and a second tap ends it', () => {
    const rig = bench();
    rig.runtime.dictate('press', TARGET);
    rig.runtime.dictate('release', TARGET);
    expect(rig.runtime.status().dictatingFor).toBe('s1');
    rig.runtime.dictate('tap', TARGET);
    expect(rig.runtime.status()).toMatchObject({ dictatingFor: null, microphoneOpen: false });
  });

  it('a phrase that arrives soon after the end still goes to the session; a late one does not', () => {
    const raw = rawVoice();
    const rig = bench({}, { voice: raw });
    rig.runtime.dictate('tap', TARGET);
    rig.runtime.dictate('tap', TARGET);
    raw.emit(spoken('primeira'));
    rig.runtime.dictate('tap', TARGET);
    rig.runtime.dictate('tap', TARGET);
    rig.clock.advance(TRANSCRIPTION_GRACE_MS);
    raw.emit(spoken('tarde demais'));
    expect(rig.dictated.map((heard) => heard.text)).toEqual(['primeira']);
    expect(rig.heard()).toEqual([]);
  });

  it('noise while dictating keeps waiting for the phrase', () => {
    const raw = rawVoice();
    const rig = bench({}, { voice: raw });
    rig.runtime.dictate('tap', TARGET);
    raw.emit(spoken('  '));
    expect(rig.runtime.status().dictatingFor).toBe('s1');
  });

  it('a release without a press changes nothing', () => {
    const rig = bench();
    rig.runtime.dictate('release', TARGET);
    expect(rig.runtime.status().dictatingFor).toBeNull();
  });

  it('dictating works with the microphone closed, muting ends one under way, and without a pipeline it is refused', () => {
    const rig = bench();
    expect(rig.runtime.status().muted).toBe(true);
    expect(rig.runtime.dictate('tap', TARGET)).toBe('accepted');
    rig.runtime.setMuted(false);
    rig.runtime.setMuted(true);
    expect(rig.runtime.status().dictatingFor).toBeNull();
    expect(bench({}, { voice: null }).runtime.dictate('tap', TARGET)).toBe('unavailable');
  });

  it('dictating while it speaks silences the voice first, and the turn still shows as thinking', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.runtime.dictate('tap', TARGET);
    expect(rig.kinds()).toContain('stop_speaking');
    expect(rig.state()).toBe('thinking');
  });
});

describe('the conversation opened in Claude Code and the window', () => {
  function terminalBrain() {
    const listeners: ((event: BrainEvent) => void)[] = [];
    const sent: string[] = [];
    const brain: Brain = {
      listen: (listener) => {
        listeners.push(listener);
        return () => undefined;
      },
      send: (turn) => sent.push(turn.text),
      interrupt: () => undefined,
    };
    const emit = (event: BrainEvent) => {
      for (const listener of listeners) listener(event);
    };
    return { brain, emit, sent };
  }

  it('handed over, the turn leaves with the released session: the status rests, names the terminal, and talking still works', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.runtime.setHandedOver('terminal-1');
    expect(rig.runtime.status()).toMatchObject({ state: 'idle', handedOverTo: 'terminal-1' });
    expect(rig.kinds()).toContain('stop_speaking');
    expect(rig.runtime.talk('tap')).toBe('accepted');
    rig.runtime.setHandedOver(null);
    expect(rig.runtime.status()).toMatchObject({ handedOverTo: null });
  });

  it('the terminal mode shows only while the conversation is open there', () => {
    const rig = bench();
    rig.runtime.setTerminalPermissionMode('plan');
    expect(rig.runtime.status().terminalPermissionMode).toBeNull();
    rig.runtime.setHandedOver('terminal-1');
    rig.runtime.setTerminalPermissionMode('plan');
    expect(rig.runtime.status().terminalPermissionMode).toBe('plan');
    rig.runtime.setHandedOver(null);
    expect(rig.runtime.status().terminalPermissionMode).toBeNull();
  });

  it('a project conversation attached shows in the status, with its terminal mode', () => {
    const rig = bench();
    const conversation = {
      folder: '/dev/shop',
      sessionId: 'session-1',
      terminalId: 'terminal-1',
      origin: 'opened' as const,
      title: 'Corrige o frete',
      canType: true,
    };
    rig.runtime.setProjectConversation(conversation);
    rig.runtime.setTerminalPermissionMode('auto');
    expect(rig.runtime.status()).toMatchObject({
      projectConversation: conversation,
      terminalPermissionMode: 'auto',
    });
    rig.runtime.setProjectConversation(null);
    expect(rig.runtime.status()).toMatchObject({
      projectConversation: null,
      terminalPermissionMode: null,
    });
  });

  it('a turn typed in the terminal shows the typed words, thinks, speaks and ends without listening after', () => {
    const raw = rawVoice();
    const { brain, emit } = terminalBrain();
    const rig = bench({}, { voice: raw, brain });
    rig.runtime.setHandedOver('terminal-1');
    emit({ kind: 'started', turnId: 'typed-1', text: 'qual o status do build?', source: 'typed' });
    expect(rig.heard()).toEqual(['qual o status do build?']);
    expect(rig.state()).toBe('thinking');
    emit({ kind: 'piece', turnId: 'typed-1', text: 'O build passou.' });
    expect(rig.state()).toBe('speaking');
    const speak = raw.voice.commands().find((command) => command.kind === 'speak');
    emit({ kind: 'done', turnId: 'typed-1', waitsForYou: false });
    raw.emit({
      kind: 'spoken',
      speechId: speak?.kind === 'speak' ? speak.speechId : '',
      completed: true,
    });
    expect(rig.said().at(-1)).toMatchObject({ text: 'O build passou.', outcome: 'done' });
    expect(rig.state()).toBe('idle');
    expect(
      raw.voice
        .commands()
        .some((command) => command.kind === 'follow_up' && command.seconds !== null),
    ).toBe(false);
  });

  it('a voice changed in the middle of a turn speaks the rest of that turn in the new voice', () => {
    const raw = rawVoice();
    const { brain, emit } = terminalBrain();
    const rig = bench({ voice: 'pf_dora' }, { voice: raw, brain });
    rig.runtime.setHandedOver('terminal-1');
    emit({ kind: 'started', turnId: 'typed-1', text: 'troca a voz', source: 'typed' });
    emit({ kind: 'piece', turnId: 'typed-1', text: 'Trocando.' });
    rig.change({ voice: 'am_adam' });
    emit({ kind: 'piece', turnId: 'typed-1', text: 'Voice changed.' });
    const speeches = () =>
      raw.voice.commands().flatMap((command) => (command.kind === 'speak' ? [command] : []));
    raw.emit({ kind: 'spoken', speechId: speeches()[0]?.speechId ?? '', completed: true });
    expect(speeches().map((speech) => [speech.text, speech.voice])).toEqual([
      ['Trocando.', 'pf_dora'],
      ['Voice changed.', 'am_adam'],
    ]);
  });

  it('a notice the service typed shows no words of the person, and the answer is still spoken', () => {
    const raw = rawVoice();
    const { brain, emit } = terminalBrain();
    const rig = bench({}, { voice: raw, brain });
    emit({
      kind: 'started',
      turnId: 'service-1',
      text: '[Aviso do serviço] o deploy terminou',
      source: 'service',
    });
    expect(rig.heard()).toEqual([]);
    emit({ kind: 'piece', turnId: 'service-1', text: 'O deploy terminou.' });
    expect(raw.voice.commands().some((command) => command.kind === 'speak')).toBe(true);
  });

  it('with the voice off, a typed turn is only text', () => {
    const raw = rawVoice();
    const { brain, emit } = terminalBrain();
    const rig = bench({ voiceOn: false }, { voice: raw, brain });
    emit({ kind: 'started', turnId: 'typed-1', text: 'oi', source: 'typed' });
    emit({ kind: 'piece', turnId: 'typed-1', text: 'Oi.' });
    emit({ kind: 'done', turnId: 'typed-1', waitsForYou: false });
    expect(raw.voice.commands().some((command) => command.kind === 'speak')).toBe(false);
    expect(rig.said().at(-1)).toMatchObject({ text: 'Oi.', outcome: 'done' });
    expect(rig.state()).toBe('idle');
  });

  it('a typed turn replaces the one in progress, and the same turn started twice opens once', () => {
    const raw = rawVoice();
    const { brain, emit } = terminalBrain();
    const rig = bench({}, { voice: raw, brain });
    emit({ kind: 'started', turnId: 'typed-1', text: 'um', source: 'typed' });
    emit({ kind: 'piece', turnId: 'typed-1', text: 'Primeiro.' });
    emit({ kind: 'started', turnId: 'typed-2', text: 'dois', source: 'typed' });
    emit({ kind: 'started', turnId: 'typed-2', text: 'dois', source: 'typed' });
    expect(rig.heard()).toEqual(['um', 'dois']);
    expect(raw.voice.commands().map((command) => command.kind)).toContain('stop_speaking');
    expect(rig.state()).toBe('thinking');
  });

  it('while unavailable, a started turn is ignored', () => {
    const raw = rawVoice();
    const { brain, emit } = terminalBrain();
    const rig = bench({}, { voice: raw, brain });
    rig.runtime.setVoiceProblem('voice_start_failed');
    emit({ kind: 'started', turnId: 'typed-1', text: 'oi', source: 'typed' });
    expect(rig.heard()).toEqual([]);
  });

  it('the native window, available or not, shown or not, is part of the status', () => {
    const rig = bench();
    expect(rig.runtime.status().window).toEqual(NO_WINDOW);
    rig.runtime.setWindow({ ...NO_WINDOW, available: true, visible: true });
    expect(rig.statuses.at(-1)?.window).toMatchObject({ available: true, visible: true });
  });
});

describe('the open conversation after a wake', () => {
  const WINDOW = DEFAULT_ASSISTANT_SETTINGS.conversationIdleSeconds * 1000;

  function wokenAndAnswered(overrides: Partial<AssistantSettings> = {}) {
    const rig = bench({ wakeByVoice: true, ...overrides });
    rig.voice.simulate({ kind: 'wake' });
    rig.say('qual é o placar');
    rig.clock.advance(LONG / 10);
    return rig;
  }

  it('a second utterance with no name reaches the assistant inside the window', () => {
    const rig = wokenAndAnswered();
    expect(rig.runtime.status().conversation).toBe('open');
    rig.clock.advance(WINDOW - LONG / 10);
    rig.say('e o tempo amanhã');
    expect(rig.heard()).toEqual(['qual é o placar', 'e o tempo amanhã']);
    expect(rig.state()).toBe('thinking');
  });

  it('the same utterance after the window is not heard, and a tone marks the sleep', () => {
    const rig = wokenAndAnswered();
    rig.clock.advance(WINDOW + 1000);
    expect(rig.runtime.status().conversation).toBe('asleep');
    expect(rig.commands()).toContainEqual({ kind: 'tone', tone: 'asleep' });
    expect(rig.commands()).toContainEqual({ kind: 'follow_up', seconds: null });
    rig.say('e o tempo amanhã');
    expect(rig.heard()).toEqual(['qual é o placar']);
  });

  it('the window counts from the end of its speech, not from the question', () => {
    const rig = bench({ wakeByVoice: true });
    rig.voice.simulate({ kind: 'wake' });
    rig.say('conta uma história');
    rig.clock.advance(1000);
    expect(rig.state()).toBe('speaking');
    let spoken = 0;
    while (rig.state() === 'speaking' || rig.state() === 'thinking') {
      rig.clock.advance(1000);
      spoken += 1000;
    }
    expect(spoken).toBeGreaterThan(0);
    rig.clock.advance(WINDOW - 2000);
    expect(rig.runtime.status().conversation).toBe('open');
    rig.clock.advance(3000);
    expect(rig.runtime.status().conversation).toBe('asleep');
  });

  it('a closing word closes at once and is not sent to the brain', () => {
    const rig = wokenAndAnswered();
    const turns = rig.said().length;
    rig.say('valeu');
    expect(rig.runtime.status().conversation).toBe('asleep');
    rig.clock.advance(LONG);
    expect(rig.said()).toHaveLength(turns);
    expect(rig.commands()).toContainEqual({ kind: 'tone', tone: 'asleep' });
  });

  it('its own voice heard back does not count as the person and does not extend the window', () => {
    const raw = rawVoice();
    const rig = bench({ voiceOn: false }, { voice: raw });
    rig.runtime.talk('tap');
    raw.emit(spoken('qual é o placar'));
    rig.clock.advance(WINDOW - 2000);
    raw.emit({ kind: 'speech_started', at: '', overlapsAssistant: true });
    raw.emit({
      kind: 'utterance',
      utterance: {
        id: 'eco',
        text: 'o placar é dois a um',
        capturedAt: '',
        source: 'microphone',
        overlapsAssistantSpeech: true,
      },
    });
    expect(rig.heard()).toEqual(['qual é o placar']);
    rig.clock.advance(3000);
    expect(rig.runtime.status().conversation).toBe('asleep');
  });

  it('with the voice off the window counts from the person, and no tone sounds', () => {
    const rig = bench({ wakeByVoice: true, voiceOn: false });
    rig.voice.simulate({ kind: 'wake' });
    rig.say('pensa devagar');
    rig.clock.advance(WINDOW - 1000);
    expect(rig.runtime.status().conversation).toBe('open');
    rig.clock.advance(1500);
    expect(rig.runtime.status().conversation).toBe('asleep');
    expect(rig.kinds()).not.toContain('tone');
  });

  it('mute and another process on the microphone close the conversation', () => {
    const muted = wokenAndAnswered();
    muted.runtime.setMuted(true);
    expect(muted.runtime.status().conversation).toBe('asleep');
    const taken = wokenAndAnswered();
    taken.voice.simulate({ kind: 'microphone_taken', by: 'zoom' });
    expect(taken.runtime.status().conversation).toBe('asleep');
  });

  it('with wake listening off, the call button opens the conversation just the same', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.say('primeira');
    rig.clock.advance(LONG / 10);
    expect(rig.runtime.status()).toMatchObject({ conversation: 'open', microphoneOpen: true });
    rig.say('segunda');
    expect(rig.heard()).toEqual(['primeira', 'segunda']);
  });
});

describe('the conversation the voice is attached to', () => {
  it('its title goes into the status, and none means no title', () => {
    const rig = bench();
    expect(rig.runtime.status().conversationTitle).toBeNull();
    rig.runtime.setConversationTitle('Corrigir o frete');
    expect(rig.statuses.at(-1)?.conversationTitle).toBe('Corrigir o frete');
    rig.runtime.setConversationTitle(null);
    expect(rig.runtime.status().conversationTitle).toBeNull();
  });
});

describe('a caption is cut only when its speech was really interrupted', () => {
  function answeredWithTheSpokenEventLate(): { raw: Rig; rig: Bench } {
    const raw = rawVoice();
    const rig = bench({}, { voice: raw });
    rig.runtime.talk('tap');
    raw.emit(spoken('oi'));
    rig.clock.advance(LONG / 10);
    expect(rig.kinds()).toContain('speak');
    expect(rig.said()[0]?.outcome).toBe('done');
    return { raw, rig };
  }

  function utterance(text: string, overlapsAssistantSpeech: boolean): VoiceEvent {
    return {
      kind: 'utterance',
      utterance: { id: text, text, capturedAt: '', source: 'microphone', overlapsAssistantSpeech },
    };
  }

  it('a new phrase that does not overlap its voice finds the answer finished, not cut', () => {
    const { raw, rig } = answeredWithTheSpokenEventLate();
    raw.emit(utterance('e aí', false));
    expect(rig.said()[0]).toMatchObject({ cut: false, outcome: 'done', text: 'Ouvi: oi.' });
    expect(rig.said()[0]?.voiced).toBe('Ouvi: oi.'.length);
    expect(rig.kinds()).not.toContain('stop_speaking');
  });

  it('a phrase said over its voice does cut it', () => {
    const { raw, rig } = answeredWithTheSpokenEventLate();
    raw.emit(utterance('e aí', true));
    expect(rig.said()[0]).toMatchObject({ cut: true });
    expect(rig.kinds()).toContain('stop_speaking');
  });
});

describe('an announcement spoken through the assistant', () => {
  it('shows as speaking while it plays and goes back to rest when it ends', () => {
    const raw = rawVoice();
    const rig = bench({}, { voice: raw });
    expect(rig.runtime.announce('Estou ouvindo.')).toBe('spoken');
    expect(rig.state()).toBe('speaking');
    const speak = rig.commands().find((command) => command.kind === 'speak');
    if (speak?.kind !== 'speak') throw new Error('nothing was spoken');
    expect(speak.text).toBe('Estou ouvindo.');
    raw.emit({ kind: 'spoken', speechId: speak.speechId, completed: true });
    expect(rig.state()).toBe('idle');
    expect(rig.captions()).toEqual([]);
  });

  it('an announcement can be spoken in another voice, for a preview, without changing the setting', () => {
    const raw = rawVoice();
    const rig = bench({}, { voice: raw });
    expect(rig.runtime.announce('Hello, I am Case.', 'bf_emma')).toBe('spoken');
    expect(rig.commands().find((command) => command.kind === 'speak')).toMatchObject({
      text: 'Hello, I am Case.',
      voice: 'bf_emma',
    });
    expect(rig.changes).toEqual([]);
  });

  it('an announcement and an answer are spoken at the speech rate of the setting, as it is now', () => {
    const raw = rawVoice();
    const rig = bench({ speechRate: 0.85 }, { voice: raw });
    rig.runtime.announce('Estou ouvindo.');
    rig.change({ speechRate: 1.25 });
    rig.runtime.announce('Mais rápido.', 'bf_emma');
    expect(
      rig
        .commands()
        .filter((command) => command.kind === 'speak')
        .map((command) => command.rate),
    ).toEqual([0.85, 1.25]);
  });

  const SAMPLE = 'Olá, eu sou Case. É assim que eu falo.';
  const silencers = {
    mute: (rig: Bench) => {
      rig.runtime.setMuted(true);
    },
    'the stop button': (rig: Bench) => {
      rig.runtime.stopSpeaking();
    },
    'the voice switched off': (rig: Bench) => {
      rig.change({ voiceOn: false });
    },
  };

  it.each(Object.entries(silencers))(
    '%s stops an announcement still being spoken, so the next phrase is not taken as its own voice',
    (_silencer, silence) => {
      const rig = bench();
      rig.runtime.announce(SAMPLE);
      expect(rig.state()).toBe('speaking');
      silence(rig);
      expect(rig.kinds()).toContain('stop_speaking');
      expect(rig.state()).toBe('idle');
      rig.change({ voiceOn: true });
      rig.runtime.talk('tap');
      expect(rig.say('qual o seu humor')).toBe(true);
      expect(rig.heard()).toEqual(['qual o seu humor']);
    },
  );

  it('with the voice off or unavailable it says why and speaks nothing; a closed microphone does not stop it', () => {
    expect(bench({ voiceOn: false }).runtime.announce('oi')).toBe('voice_off');
    const closed = bench();
    expect(closed.runtime.status().muted).toBe(true);
    expect(closed.runtime.announce('oi')).toBe('spoken');
    expect(bench({}, { voice: null }).runtime.announce('oi')).toBe('unavailable');
  });
});

describe('a pause in the middle of a request, while the assistant thinks', () => {
  function thinking() {
    const raw = rawVoice();
    const thinker = manualBrain();
    const rig = bench({}, { voice: raw, brain: thinker.brain });
    rig.runtime.talk('tap');
    raw.emit({ kind: 'speech_started', at: '', overlapsAssistant: false });
    raw.emit({ kind: 'speech_ended', at: '' });
    raw.emit(heard('abre o relatório'));
    expect(rig.state()).toBe('thinking');
    const speakAgain = () => {
      raw.emit({ kind: 'speech_started', at: '', overlapsAssistant: false });
    };
    return { raw, thinker, rig, speakAgain };
  }

  it('speaking again shows listening, cancels nothing yet, and the next piece joins the first in one request and one caption', () => {
    const { raw, thinker, rig, speakAgain } = thinking();
    const first = thinker.last();
    speakAgain();
    expect(rig.state()).toBe('listening');
    expect(thinker.interrupted).toEqual([]);
    raw.emit({ kind: 'speech_ended', at: '' });
    raw.emit(heard('do mês passado'));
    expect(thinker.interrupted).toEqual([first]);
    expect(thinker.sent.map((turn) => turn.text)).toEqual([
      'abre o relatório',
      'abre o relatório do mês passado',
    ]);
    expect(rig.heard()).toEqual(['abre o relatório do mês passado']);
    expect(rig.state()).toBe('thinking');
  });

  it('waiting for a yes or a no, the next window ends on a short silence; after a plain answer it does not', () => {
    const raw = rawVoice();
    const thinker = manualBrain();
    const rig = bench({ wakeByVoice: true }, { voice: raw, brain: thinker.brain });
    const answer = (waitsForYou: boolean) => {
      raw.emit({ kind: 'wake', phrase: 'ei', at: '' });
      raw.emit(heard('mescla a revisão'));
      thinker.emit({ kind: 'piece', turnId: thinker.last(), text: 'Posso mesclar?' });
      thinker.emit({ kind: 'done', turnId: thinker.last(), waitsForYou });
      const speak = rig.commands().findLast((command) => command.kind === 'speak');
      raw.emit({
        kind: 'spoken',
        speechId: speak?.kind === 'speak' ? speak.speechId : '',
        completed: true,
      });
      return rig.commands().findLast((command) => command.kind === 'follow_up');
    };
    expect(answer(true)).toEqual({
      kind: 'follow_up',
      seconds: DEFAULT_ASSISTANT_SETTINGS.conversationIdleSeconds,
      endOfSpeechMs: QUICK_ANSWER_END_OF_SPEECH_MS,
    });
    expect(rig.state()).toBe('waiting');
    rig.runtime.talk('tap');
    rig.runtime.talk('tap');
    expect(answer(false)).toEqual({
      kind: 'follow_up',
      seconds: DEFAULT_ASSISTANT_SETTINGS.conversationIdleSeconds,
    });
  });

  it('a third piece chains the same way', () => {
    const { raw, thinker, rig, speakAgain } = thinking();
    speakAgain();
    raw.emit(heard('do mês passado'));
    speakAgain();
    raw.emit(heard('e manda por email'));
    expect(thinker.sent.at(-1)?.text).toBe('abre o relatório do mês passado e manda por email');
    expect(rig.heard()).toEqual(['abre o relatório do mês passado e manda por email']);
  });

  it('once the answer is being spoken, speaking again is not joined: it waits for the turn and goes alone', () => {
    const { raw, thinker, rig, speakAgain } = thinking();
    thinker.emit({ kind: 'piece', turnId: thinker.last(), text: 'Abrindo.' });
    expect(rig.state()).toBe('speaking');
    const speak = rig.commands().find((command) => command.kind === 'speak');
    if (speak?.kind !== 'speak') throw new Error('nothing was spoken');
    raw.emit({ kind: 'spoken', speechId: speak.speechId, completed: true });
    speakAgain();
    raw.emit(heard('o de março'));
    expect(thinker.sent.map((turn) => turn.text)).toEqual(['abre o relatório']);
    thinker.emit({ kind: 'done', turnId: thinker.last(), waitsForYou: false });
    expect(thinker.sent.at(-1)?.text).toBe('o de março');
  });

  it('with the voice off, an answer already on the screen counts as given: speaking again is not joined and waits for the turn', () => {
    const { raw, thinker, rig, speakAgain } = thinking();
    rig.change({ voiceOn: false });
    thinker.emit({ kind: 'piece', turnId: thinker.last(), text: 'Abrindo.' });
    speakAgain();
    expect(rig.state()).toBe('thinking');
    raw.emit(heard('o de março'));
    expect(thinker.interrupted).toEqual([]);
    thinker.emit({ kind: 'done', turnId: thinker.last(), waitsForYou: false });
    expect(thinker.sent.at(-1)?.text).toBe('o de março');
  });

  it('after the window, speaking again is not joined: it waits for the turn and goes alone', () => {
    const { raw, thinker, rig, speakAgain } = thinking();
    rig.clock.advance(CONTINUE_WINDOW_MS + 1);
    speakAgain();
    expect(rig.state()).toBe('thinking');
    raw.emit(heard('do mês passado'));
    expect(thinker.interrupted).toEqual([]);
    thinker.emit({ kind: 'done', turnId: thinker.last(), waitsForYou: false });
    expect(thinker.sent.at(-1)?.text).toBe('do mês passado');
  });

  it('when a tool already ran in the turn, it is not joined: the new speech waits for the turn and goes alone', () => {
    const { raw, thinker, rig, speakAgain } = thinking();
    thinker.emit({ kind: 'acted', turnId: thinker.last() });
    speakAgain();
    expect(rig.state()).toBe('thinking');
    raw.emit(heard('do mês passado'));
    expect(thinker.interrupted).toEqual([]);
    thinker.emit({ kind: 'done', turnId: thinker.last(), waitsForYou: false });
    expect(thinker.sent.at(-1)?.text).toBe('do mês passado');
  });

  it('a dropped capture cancels nothing: the turn goes on, and an answer that came meanwhile is spoken', () => {
    const { raw, thinker, rig, speakAgain } = thinking();
    speakAgain();
    thinker.emit({ kind: 'piece', turnId: thinker.last(), text: 'Abrindo o relatório.' });
    thinker.emit({ kind: 'done', turnId: thinker.last(), waitsForYou: false });
    expect(rig.kinds()).not.toContain('speak');
    raw.emit({ kind: 'utterance_dropped', reason: 'noise' });
    expect(thinker.interrupted).toEqual([]);
    expect(rig.state()).toBe('speaking');
    const speak = rig.commands().find((command) => command.kind === 'speak');
    expect(speak).toMatchObject({ text: 'Abrindo o relatório.' });
  });

  it('when nothing is heard after the pause, the turn goes on thinking', () => {
    const { raw, thinker, rig, speakAgain } = thinking();
    speakAgain();
    raw.emit({ kind: 'speech_ended', at: '' });
    rig.clock.advance(HEARD_NOTHING_MS);
    expect(rig.state()).toBe('thinking');
    expect(thinker.interrupted).toEqual([]);
  });
});

describe('a caption goes out only when it changed', () => {
  it('a piece that adds nothing and a repeated end publish nothing new', () => {
    const listeners = new Set<(event: BrainEvent) => void>();
    const turns: string[] = [];
    const brain: Brain = {
      listen: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      send: (turn) => turns.push(turn.turnId),
      interrupt: () => undefined,
    };
    const tell = (event: BrainEvent) => {
      for (const listener of listeners) listener(event);
    };
    const rig = bench({ voiceOn: false }, { brain });
    rig.runtime.talk('tap');
    rig.say('oi');
    const turnId = turns[0] ?? '';
    tell({ kind: 'piece', turnId, text: 'Olá.' });
    tell({ kind: 'piece', turnId, text: '' });
    tell({ kind: 'done', turnId, waitsForYou: false });
    tell({ kind: 'done', turnId, waitsForYou: false });
    const signatures = rig
      .publishedCaptions()
      .filter((caption) => caption.role === 'assistant')
      .map((caption) => JSON.stringify(caption));
    expect(signatures).toHaveLength(2);
    expect(new Set(signatures).size).toBe(2);
  });
});

describe('listening shows from the first moment of the person speech', () => {
  function inConversation() {
    const rig = bench({ wakeByVoice: true });
    rig.voice.simulate({ kind: 'wake' });
    rig.say('qual é o placar');
    rig.clock.advance(LONG / 10);
    expect(rig.state()).toBe('idle');
    return rig;
  }

  it('the state is listening as soon as the speech starts, before the phrase arrives', () => {
    const rig = inConversation();
    const before = rig.statuses.length;
    rig.voice.simulate({ kind: 'say', text: 'e o tempo amanhã', durationMs: 3000 });
    expect(rig.state()).toBe('listening');
    expect(rig.heard()).toEqual(['qual é o placar']);
    rig.clock.advance(3000);
    expect(rig.heard()).toEqual(['qual é o placar', 'e o tempo amanhã']);
    const states = rig.statuses.slice(before).map((status) => status.state);
    expect(states.slice(0, 2)).toEqual(['listening', 'thinking']);
    expect(states.filter((state, index) => state === states[index - 1])).toEqual([]);
  });

  it('a capture the voice drops goes back to rest, with no turn', () => {
    const rig = inConversation();
    const turns = rig.said().length;
    rig.voice.simulate({ kind: 'noise', durationMs: 300 });
    expect(rig.state()).toBe('listening');
    rig.clock.advance(300);
    expect(rig.state()).toBe('idle');
    expect(rig.said()).toHaveLength(turns);
  });

  it('a capture that ends with nothing at all goes back to rest after a while', () => {
    const raw = rawVoice();
    const rig = bench({}, { voice: raw });
    rig.runtime.talk('tap');
    expect(rig.runtime.status()).toMatchObject({ state: 'idle', conversation: 'open' });
    raw.emit({ kind: 'speech_started', at: '', overlapsAssistant: false });
    expect(rig.state()).toBe('listening');
    raw.emit({ kind: 'speech_ended', at: '' });
    rig.clock.advance(HEARD_NOTHING_MS - 1);
    expect(rig.state()).toBe('listening');
    rig.clock.advance(1);
    expect(rig.state()).toBe('idle');
  });

  it('its own voice heard back never shows listening', () => {
    const rig = inConversation();
    const before = rig.statuses.length;
    rig.voice.simulate({ kind: 'say', text: 'conta uma história', durationMs: 100 });
    rig.clock.advance(1500);
    expect(rig.state()).toBe('speaking');
    rig.voice.simulate({ kind: 'noise', durationMs: 200 });
    rig.clock.advance(300);
    const afterSpeaking = rig.statuses.slice(before).map((status) => status.state);
    const firstSpeaking = afterSpeaking.indexOf('speaking');
    expect(afterSpeaking.slice(firstSpeaking)).not.toContain('listening');
  });
});

describe('a spoken request to a project conversation, shown before it goes', () => {
  const DELAY = 3000;
  const PROJECT = {
    folder: '/dev/shop',
    sessionId: 'session-1',
    terminalId: 'terminal-1',
    origin: 'opened' as const,
    title: 'Corrige o frete',
    canType: true,
  };

  function held(overrides: Partial<AssistantSettings> = {}) {
    const rig = bench({ projectRequestDelayMs: DELAY, ...overrides });
    rig.runtime.setProjectConversation(PROJECT);
    rig.runtime.talk('tap');
    expect(rig.say('corrige o frete')).toBe(true);
    return rig;
  }

  it('waits for the window with the text in the status, then goes by itself in silence', () => {
    const rig = held();
    const shownAt = rig.clock.now().getTime();
    expect(rig.runtime.status().pendingRequest).toMatchObject({
      text: 'corrige o frete',
      sendsAt: new Date(shownAt + DELAY).toISOString(),
    });
    expect(rig.heard()).toEqual([]);
    expect(rig.state()).not.toBe('thinking');
    expect(rig.runtime.status().microphoneOpen).toBe(true);
    rig.clock.advance(DELAY - 1);
    expect(rig.heard()).toEqual([]);
    rig.clock.advance(1);
    expect(rig.heard()).toEqual(['corrige o frete']);
    expect(rig.runtime.status()).toMatchObject({ state: 'thinking', pendingRequest: null });
  });

  it.each(['não', 'cancela', 'ei Case, não'])(
    '"%s" drops it, leaves a canceled line and sends nothing',
    (refusal) => {
      const rig = held();
      expect(rig.say(refusal)).toBe(true);
      expect(rig.runtime.status().pendingRequest).toBeNull();
      expect(rig.captions()).toEqual([
        expect.objectContaining({ role: 'person', text: 'corrige o frete', outcome: 'canceled' }),
      ]);
      rig.clock.advance(LONG);
      expect(rig.said()).toEqual([]);
    },
  );

  it('anything else said in the window, without the wake word, replaces the text and restarts the window', () => {
    const rig = held();
    const first = rig.runtime.status().pendingRequest;
    rig.clock.advance(DELAY - SAYING - 100);
    expect(rig.say('corrige o frete de São Paulo')).toBe(true);
    const correctedAt = rig.clock.now().getTime();
    expect(rig.runtime.status().pendingRequest).toEqual({
      id: first?.id,
      text: 'corrige o frete de São Paulo',
      sendsAt: new Date(correctedAt + DELAY).toISOString(),
    });
    rig.clock.advance(DELAY - 1);
    expect(rig.heard()).toEqual([]);
    rig.clock.advance(1);
    expect(rig.heard()).toEqual(['corrige o frete de São Paulo']);
  });

  it('keeps listening through a window longer than the conversation silence', () => {
    const rig = held({ projectRequestDelayMs: 10_000, conversationIdleSeconds: 5 });
    rig.clock.advance(1000 * 7);
    expect(rig.runtime.status()).toMatchObject({ conversation: 'open', microphoneOpen: true });
    expect(rig.say('corrige o frete de São Paulo')).toBe(true);
    expect(rig.runtime.status().pendingRequest?.text).toBe('corrige o frete de São Paulo');
  });

  it('the stop word only silences the voice: the request stays pending and goes', () => {
    const rig = held();
    expect(rig.say('para')).toBe(true);
    expect(rig.runtime.status().pendingRequest?.text).toBe('corrige o frete');
    rig.clock.advance(DELAY);
    expect(rig.heard()).toEqual(['para', 'corrige o frete']);
    expect(rig.runtime.status().pendingRequest).toBeNull();
  });

  it('can be sent or dropped at once from the screen, and nothing pending says so', () => {
    const sent = held();
    expect(sent.runtime.settlePendingRequest('send')).toBe(true);
    expect(sent.heard()).toEqual(['corrige o frete']);
    expect(sent.runtime.settlePendingRequest('send')).toBe(false);
    const dropped = held();
    expect(dropped.runtime.settlePendingRequest('cancel')).toBe(true);
    expect(dropped.captions()).toEqual([
      expect.objectContaining({ text: 'corrige o frete', outcome: 'canceled' }),
    ]);
    expect(dropped.runtime.settlePendingRequest('cancel')).toBe(false);
  });

  it('a conversation that stops taking text drops what was pending for it', () => {
    const rig = held();
    rig.runtime.setProjectConversation(null);
    expect(rig.runtime.status().pendingRequest).toBeNull();
    rig.clock.advance(LONG);
    expect(rig.captions()).toEqual([expect.objectContaining({ outcome: 'canceled' })]);
    expect(rig.said()).toEqual([]);
  });

  it('goes straight with no delay, without a project conversation, or to one that cannot take text', () => {
    const noDelay = held({ projectRequestDelayMs: 0 });
    expect(noDelay.heard()).toEqual(['corrige o frete']);
    const ownConversation = bench({ projectRequestDelayMs: DELAY });
    ownConversation.runtime.talk('tap');
    ownConversation.say('corrige o frete');
    expect(ownConversation.heard()).toEqual(['corrige o frete']);
    const elsewhere = bench({ projectRequestDelayMs: DELAY });
    elsewhere.runtime.setProjectConversation({ ...PROJECT, canType: false });
    elsewhere.runtime.talk('tap');
    elsewhere.say('corrige o frete');
    expect(elsewhere.heard()).toEqual(['corrige o frete']);
  });
});

describe('the microphone permission and the speech that does not need it', () => {
  function followedBrain() {
    const listeners: ((event: BrainEvent) => void)[] = [];
    const brain: Brain = {
      listen: (listener) => {
        listeners.push(listener);
        return () => undefined;
      },
      send: () => undefined,
      interrupt: () => undefined,
    };
    return {
      brain,
      emit: (event: BrainEvent) => {
        for (const listener of listeners) listener(event);
      },
    };
  }
  const PROJECT = {
    folder: '/dev/shop',
    sessionId: 'session-1',
    terminalId: null,
    origin: 'running' as const,
    title: 'Corrige o frete',
    canType: true,
  };
  const asks = (rig: Bench) => rig.kinds().filter((kind) => kind === 'ask_microphone').length;

  it('only the person asks for the microphone: wake listening on, a call, a press, attaching a conversation', () => {
    const raw = rawVoice();
    const rig = bench({}, { voice: raw });
    expect(asks(rig)).toBe(0);
    rig.runtime.talk('tap');
    expect(asks(rig)).toBe(1);
    rig.runtime.talk('tap');
    expect(asks(rig)).toBe(1);
    rig.runtime.talk('press');
    expect(asks(rig)).toBe(2);
    rig.change({ wakeByVoice: true });
    rig.change({ wakeByVoice: true });
    expect(asks(rig)).toBe(3);
    rig.runtime.setProjectConversation(PROJECT);
    rig.runtime.setProjectConversation({ ...PROJECT, title: 'outro título' });
    expect(asks(rig)).toBe(4);
  });

  it('wake listening on at start asks for the microphone and listens for the wake phrase, with no talk action', () => {
    const raw = rawVoice();
    const rig = bench({ wakeByVoice: true }, { voice: raw });
    const sent = rig.commands().map((command) => command.kind);
    expect(sent).not.toContain('talk');
    expect(sent.indexOf('ask_microphone')).toBeGreaterThanOrEqual(0);
    expect(sent.indexOf('ask_microphone')).toBeLessThan(sent.indexOf('open_microphone'));
    expect(rig.commands()).toContainEqual({
      kind: 'wake_by_voice',
      enabled: true,
      phrases: ['ei Case', 'oi Case', 'ô Case'],
    });
    expect(rig.runtime.status()).toMatchObject({ microphoneOpen: true, muted: false });
  });

  it('wake listening asks for the microphone again whenever the voice comes back, right before it opens it', () => {
    const raw = rawVoice();
    const rig = bench({ wakeByVoice: true }, { voice: raw });
    rig.runtime.setVoiceProblem('voice_starting');
    const before = rig.commands().length;
    rig.runtime.setVoiceProblem(null);
    expect(rig.commands().slice(before)).toEqual([
      { kind: 'ask_microphone' },
      { kind: 'wake_by_voice', enabled: true, phrases: ['ei Case', 'oi Case', 'ô Case'] },
      { kind: 'open_microphone', glossary: [] },
    ]);
  });

  it('with wake listening off nothing asks for the microphone at start', () => {
    const raw = rawVoice();
    const rig = bench({}, { voice: raw });
    expect(asks(rig)).toBe(0);
    expect(rig.kinds()).not.toContain('open_microphone');
  });

  it('the dialog waiting for an answer has its own reason, and a permission never asked blocks nothing', () => {
    const raw = rawVoice();
    const rig = bench({}, { voice: raw });
    raw.emit({ kind: 'microphone_health', delivering: false, problem: 'permission_unasked' });
    rig.clock.advance(HEALTH_SETTLE_MS);
    expect(rig.runtime.status().reason).toBeNull();
    expect(rig.runtime.talk('tap')).toBe('accepted');
    raw.emit({ kind: 'microphone_health', delivering: false, problem: 'permission_pending' });
    rig.clock.advance(HEALTH_SETTLE_MS);
    expect(rig.runtime.status().reason).toBe('microphone_permission_pending');
  });

  it('a microphone problem never silences an answer to a typed request, nor an announcement', () => {
    const raw = rawVoice();
    const { brain, emit } = followedBrain();
    const rig = bench({}, { voice: raw, brain });
    rig.runtime.setProjectConversation(PROJECT);
    emit({ kind: 'started', turnId: 'typed-1', text: 'oi, teste', source: 'typed' });
    raw.emit({ kind: 'microphone_health', delivering: false, problem: 'permission' });
    rig.clock.advance(HEALTH_SETTLE_MS);
    expect(rig.runtime.status().reason).toBe('microphone_permission');
    emit({ kind: 'piece', turnId: 'typed-1', text: 'Estou aqui.' });
    expect(rig.commands()).toContainEqual(
      expect.objectContaining({ kind: 'speak', text: 'Estou aqui.' }),
    );
    expect(rig.runtime.status().state).toBe('speaking');
    expect(rig.said()).toEqual([expect.objectContaining({ text: 'Estou aqui.', cut: false })]);
    emit({ kind: 'started', turnId: 'typed-2', text: 'e agora?', source: 'typed' });
    expect(rig.heard()).toEqual(['oi, teste', 'e agora?']);
    expect(rig.runtime.announce('O microfone não está liberado.')).toBe('spoken');
  });
});

describe('a new request to a project conversation that is working', () => {
  const PROJECT = {
    folder: '/dev/shop',
    sessionId: 'session-1',
    terminalId: null,
    origin: 'running' as const,
    title: 'Corrige o frete',
    canType: true,
  };

  function countingBrain() {
    const sent: string[] = [];
    const interrupted: string[] = [];
    const brain: Brain = {
      listen: () => () => undefined,
      send: (turn) => sent.push(turn.text),
      interrupt: (turnId) => interrupted.push(turnId),
    };
    return { brain, sent, interrupted };
  }

  it('is typed without interrupting it, and so is "cancela"', () => {
    const { brain, sent, interrupted } = countingBrain();
    const rig = bench({ projectRequestDelayMs: 0 }, { brain });
    rig.runtime.setProjectConversation(PROJECT);
    rig.runtime.talk('tap');
    rig.say('roda os testes');
    rig.clock.advance(CONTINUE_WINDOW_MS + 1);
    rig.say('e olha o lint também');
    rig.clock.advance(CONTINUE_WINDOW_MS + 1);
    rig.say('cancela');
    expect(sent).toEqual(['roda os testes', 'e olha o lint também', 'cancela']);
    expect(interrupted).toEqual([]);
  });

  it('in the assistant own conversation a new request waits for the turn instead of replacing it', () => {
    const { brain, sent, interrupted } = countingBrain();
    const rig = bench({}, { brain });
    rig.runtime.talk('tap');
    rig.say('roda os testes');
    rig.clock.advance(CONTINUE_WINDOW_MS + 1);
    rig.say('e olha o lint também');
    expect(interrupted).toEqual([]);
    expect(sent).toEqual(['roda os testes']);
    expect(rig.heard()).toEqual(['roda os testes', 'e olha o lint também']);
  });

  it('while it waits for an answer in its terminal, a spoken request stays pending, even with no delay, until it is answered', () => {
    const { brain, sent } = countingBrain();
    const rig = bench({ projectRequestDelayMs: 0 }, { brain });
    rig.runtime.setProjectConversation({ ...PROJECT, waitingInTerminal: true });
    rig.runtime.talk('tap');
    rig.say('sim, pode seguir');
    rig.clock.advance(LONG);
    expect(sent).toEqual([]);
    expect(rig.runtime.status().pendingRequest?.text).toBe('sim, pode seguir');
    expect(rig.runtime.settlePendingRequest('send')).toBe(true);
    expect(sent).toEqual([]);
    rig.runtime.setProjectConversation({ ...PROJECT, waitingInTerminal: false });
    expect(sent).toEqual(['sim, pode seguir']);
    expect(rig.runtime.status().pendingRequest).toBeNull();
  });
});

describe('a reply goes to whoever spoke last', () => {
  const DELAY = 3000;
  const PROJECT = {
    folder: '/dev/shop',
    sessionId: 'session-1',
    terminalId: 'terminal-1',
    origin: 'opened' as const,
    title: 'Corrige o frete',
    canType: true,
  };
  const NOTICE = 'Aviso: a sessão do seletor mandou outra pergunta.';

  function attached() {
    const listeners: ((event: BrainEvent) => void)[] = [];
    const sent: BrainTurn[] = [];
    const brain: Brain = {
      listen: (listener) => {
        listeners.push(listener);
        return () => undefined;
      },
      send: (turn) => sent.push(turn),
      interrupt: () => undefined,
    };
    const emit = (event: BrainEvent) => {
      for (const listener of listeners) listener(event);
    };
    const rig = bench({ projectRequestDelayMs: DELAY }, { brain });
    rig.runtime.setProjectConversation(PROJECT);
    const spokenTurn = (turn: { turnId: string; text: string; notice: boolean }) => {
      emit({ kind: 'piece', turnId: turn.turnId, text: turn.text });
      emit({ kind: 'done', turnId: turn.turnId, waitsForYou: false, notice: turn.notice });
      rig.clock.advance(LONG / 20);
    };
    const inConversation = () => {
      rig.runtime.talk('tap');
      rig.say('como está o frete');
      rig.clock.advance(DELAY);
      spokenTurn({ turnId: sent.at(-1)?.turnId ?? '', text: 'O frete está certo.', notice: false });
    };
    return { rig, sent, spokenTurn, inConversation };
  }

  it('a request spoken in the window right after a notice answers that notice and goes at once', () => {
    const { rig, sent, spokenTurn, inConversation } = attached();
    inConversation();
    spokenTurn({ turnId: 'service-1', text: NOTICE, notice: true });
    expect(rig.runtime.status().conversation).toBe('open');
    rig.say('tá, tudo bem, eu já respondi ela');
    expect(rig.runtime.status().pendingRequest).toBeNull();
    expect(sent.at(-1)).toMatchObject({
      text: 'tá, tudo bem, eu já respondi ela',
      answersNotice: 'service-1',
    });
  });

  it('a notice is answered once: after that reply is cancelled, the next request goes to the project', () => {
    const { rig, sent, spokenTurn, inConversation } = attached();
    inConversation();
    spokenTurn({ turnId: 'service-1', text: NOTICE, notice: true });
    rig.say('tá, já respondi ela');
    expect(sent.at(-1)).toMatchObject({ answersNotice: 'service-1' });
    rig.say('cancela');
    rig.say('então abre o PR');
    rig.clock.advance(DELAY);
    expect(sent.at(-1)?.text).toBe('então abre o PR');
    expect(sent.at(-1)).not.toHaveProperty('answersNotice');
  });

  it('a request spoken after a project answer still goes to the project conversation, shown first', () => {
    const { rig, sent, inConversation } = attached();
    inConversation();
    rig.say('então abre o PR');
    expect(rig.runtime.status().pendingRequest?.text).toBe('então abre o PR');
    rig.clock.advance(DELAY);
    expect(sent.at(-1)?.text).toBe('então abre o PR');
    expect(sent.at(-1)).not.toHaveProperty('answersNotice');
  });

  it('after the window of the notice closes, a request goes to the project conversation again', () => {
    const { rig, sent, spokenTurn, inConversation } = attached();
    inConversation();
    spokenTurn({ turnId: 'service-1', text: NOTICE, notice: true });
    rig.clock.advance(LONG);
    expect(rig.runtime.status().conversation).toBe('asleep');
    rig.runtime.talk('tap');
    rig.say('já respondi');
    rig.clock.advance(DELAY);
    expect(sent.at(-1)?.text).toBe('já respondi');
    expect(sent.at(-1)).not.toHaveProperty('answersNotice');
  });

  it('a notice spoken while the conversation sleeps opens no window to answer it', () => {
    const { rig, sent, spokenTurn } = attached();
    spokenTurn({ turnId: 'service-1', text: NOTICE, notice: true });
    rig.runtime.talk('tap');
    rig.say('já respondi');
    rig.clock.advance(DELAY);
    expect(sent.at(-1)).toMatchObject({ text: 'já respondi' });
    expect(sent.at(-1)).not.toHaveProperty('answersNotice');
  });
});

describe('what the person says while the assistant own turn is running', () => {
  function working(overrides: Partial<AssistantSettings> = {}) {
    const raw = rawVoice();
    const thinker = manualBrain();
    const rig = bench(overrides, { voice: raw, brain: thinker.brain });
    rig.runtime.talk('tap');
    raw.emit(heard('abre o relatório'));
    rig.clock.advance(CONTINUE_WINDOW_MS + 1);
    const first = thinker.last();
    const end = () => {
      thinker.emit({ kind: 'piece', turnId: first, text: 'Abri.' });
      thinker.emit({ kind: 'done', turnId: first, waitsForYou: false });
      const speak = rig.commands().findLast((command) => command.kind === 'speak');
      if (speak?.kind === 'speak') {
        raw.emit({ kind: 'spoken', speechId: speak.speechId, completed: true });
      }
    };
    return { raw, thinker, rig, first, end };
  }

  function personLine(rig: Bench, text: string) {
    return rig.captions().find((caption) => caption.role === 'person' && caption.text === text);
  }

  it('a request said while it thinks is kept, shown as waiting, and goes when the turn ends', () => {
    const { raw, thinker, rig, end } = working();
    raw.emit(heard('e manda por email'));
    expect(thinker.sent.map((turn) => turn.text)).toEqual(['abre o relatório']);
    expect(thinker.interrupted).toEqual([]);
    expect(personLine(rig, 'e manda por email')?.outcome).toBe('open');
    expect(rig.state()).toBe('thinking');
    end();
    expect(thinker.sent.at(-1)?.text).toBe('e manda por email');
    expect(personLine(rig, 'e manda por email')?.outcome).toBe('done');
    expect(rig.state()).toBe('thinking');
  });

  const AUDIO_START = '2026-11-29T12:00:00.000Z';
  const AUDIO_END = '2026-11-29T12:00:01.500Z';

  it('thinking: the person speaking is reported as heard while the state stays thinking, and that stops when the speech ends', () => {
    const { raw, rig } = working();
    expect(rig.runtime.status()).toMatchObject({ state: 'thinking', hearingWhileThinking: false });
    raw.emit({ kind: 'speech_started', at: AUDIO_START, overlapsAssistant: false });
    expect(rig.runtime.status()).toMatchObject({ state: 'thinking', hearingWhileThinking: true });
    raw.emit({ kind: 'speech_ended', at: AUDIO_END });
    expect(rig.runtime.status()).toMatchObject({ state: 'thinking', hearingWhileThinking: false });
  });

  it('outside a thinking turn, the person speaking is shown by the listening state, never reported as heard while thinking', () => {
    const raw = rawVoice();
    const rig = bench({}, { voice: raw, brain: manualBrain().brain });
    rig.runtime.talk('tap');
    raw.emit({ kind: 'speech_started', at: AUDIO_START, overlapsAssistant: false });
    expect(rig.runtime.status()).toMatchObject({ state: 'listening', hearingWhileThinking: false });
  });

  it('thinking: a speech start the pipeline releases after that speech already ended does not leave it reported as heard', () => {
    const { raw, rig } = working();
    raw.emit({ kind: 'speech_ended', at: AUDIO_END });
    raw.emit({ kind: 'speech_started', at: AUDIO_START, overlapsAssistant: false });
    expect(rig.runtime.status()).toMatchObject({ state: 'thinking', hearingWhileThinking: false });
  });

  it('thinking: sound over the assistant own voice is not reported as the person being heard', () => {
    const { raw, rig } = working();
    raw.emit({ kind: 'speech_started', at: AUDIO_START, overlapsAssistant: true });
    expect(rig.runtime.status().hearingWhileThinking).toBe(false);
  });

  it('thinking: a microphone that stops delivering mid-speech and comes back does not leave the person reported as heard', () => {
    const { raw, rig } = working();
    raw.emit({ kind: 'speech_started', at: AUDIO_START, overlapsAssistant: false });
    raw.emit({ kind: 'microphone_health', delivering: false });
    rig.clock.advance(HEALTH_SETTLE_MS);
    raw.emit({ kind: 'microphone_health', delivering: true });
    rig.clock.advance(HEALTH_SETTLE_MS);
    expect(rig.runtime.status()).toMatchObject({
      state: 'thinking',
      microphoneOpen: true,
      hearingWhileThinking: false,
    });
  });

  it('the answer of the running turn is still spoken after a request waits', () => {
    const { raw, thinker, rig, first } = working();
    raw.emit(heard('e manda por email'));
    thinker.emit({ kind: 'piece', turnId: first, text: 'Abri.' });
    expect(rig.commands().findLast((command) => command.kind === 'speak')).toMatchObject({
      text: 'Abri.',
    });
  });

  it('several requests said during one turn go together, in order, as one request', () => {
    const { raw, thinker, end } = working();
    raw.emit(heard('e manda por email'));
    raw.emit(heard('para o time todo'));
    end();
    expect(thinker.sent.map((turn) => turn.text)).toEqual([
      'abre o relatório',
      'e manda por email para o time todo',
    ]);
  });

  it.each(['para o que está fazendo', 'encerra isso', 'pausa o trabalho'])(
    'an order to stop the work, "%s", said mid-turn, reaches the brain as a queued message and the turn is not killed',
    (order) => {
      const { raw, thinker, rig, end } = working();
      raw.emit(heard(order));
      expect(thinker.interrupted).toEqual([]);
      expect(personLine(rig, order)?.outcome).toBe('open');
      end();
      expect(thinker.sent.map((turn) => turn.text)).toEqual(['abre o relatório', order]);
      expect(thinker.interrupted).toEqual([]);
    },
  );

  it('a bare stop phrase mid-turn only silences the voice: the turn keeps running, shown as thinking, and the word joins the queue', () => {
    const { raw, thinker, rig, end } = working();
    raw.emit(heard('e manda por email'));
    raw.emit(heard('para'));
    expect(rig.state()).toBe('thinking');
    expect(thinker.interrupted).toEqual([]);
    expect(personLine(rig, 'para')?.outcome).toBe('open');
    expect(thinker.sent).toHaveLength(1);
    end();
    expect(thinker.sent.map((turn) => turn.text)).toEqual([
      'abre o relatório',
      'e manda por email para',
    ]);
    expect(rig.commands()).not.toContainEqual(expect.objectContaining({ text: 'Abri.' }));
  });

  it('"cancela" mid-turn neither interrupts the turn nor drops what waited: it joins the queue', () => {
    const { raw, thinker, rig, end } = working();
    raw.emit(heard('e manda por email'));
    raw.emit(heard('cancela'));
    expect(thinker.interrupted).toEqual([]);
    expect(personLine(rig, 'e manda por email')?.outcome).toBe('open');
    end();
    expect(thinker.sent.map((turn) => turn.text)).toEqual([
      'abre o relatório',
      'e manda por email cancela',
    ]);
  });

  it('a closing phrase mid-turn closes the conversation without interrupting the turn, which shows as thinking, is never sent, and what waited still goes', () => {
    const { raw, thinker, rig, end } = working();
    raw.emit(heard('e manda por email'));
    raw.emit(heard('valeu'));
    expect(rig.runtime.status()).toMatchObject({ conversation: 'asleep', state: 'thinking' });
    expect(thinker.interrupted).toEqual([]);
    expect(personLine(rig, 'e manda por email')?.outcome).toBe('open');
    end();
    expect(thinker.sent.map((turn) => turn.text)).toEqual([
      'abre o relatório',
      'e manda por email',
    ]);
  });

  const callsWhileItWorks = [
    {
      call: 'a wake',
      begin: (rig: Bench, raw: Rig) => {
        raw.emit({ kind: 'wake', phrase: 'ei Case', at: '' });
        expect(rig.state()).toBe('listening');
      },
    },
    {
      call: 'pressing the talk button',
      begin: (rig: Bench) => {
        rig.runtime.talk('press');
        expect(rig.state()).toBe('listening');
        rig.clock.advance(TAP_MS);
        rig.runtime.talk('release');
      },
    },
  ];

  it.each(callsWhileItWorks)(
    'thinking: $call does not cut the answer, which is still spoken when it arrives, and the request is queued',
    ({ begin }) => {
      const { raw, thinker, rig, first } = working({ wakeByVoice: true });
      begin(rig, raw);
      raw.emit(heard('e manda por email'));
      expect(personLine(rig, 'e manda por email')?.outcome).toBe('open');
      expect(thinker.sent).toHaveLength(1);
      thinker.emit({ kind: 'piece', turnId: first, text: 'Abri.' });
      expect(rig.commands().findLast((command) => command.kind === 'speak')).toMatchObject({
        text: 'Abri.',
      });
      expect(rig.said()[0]).toMatchObject({ text: 'Abri.', cut: false });
    },
  );

  it.each(callsWhileItWorks)(
    'thinking: an answer that arrives while $call listens is spoken after the request, and the request goes when it ends',
    ({ begin }) => {
      const { raw, thinker, rig, first } = working({ wakeByVoice: true });
      begin(rig, raw);
      thinker.emit({ kind: 'piece', turnId: first, text: 'Abri.' });
      thinker.emit({ kind: 'done', turnId: first, waitsForYou: false });
      expect(rig.kinds()).not.toContain('speak');
      raw.emit(heard('e manda por email'));
      const speak = rig.commands().findLast((command) => command.kind === 'speak');
      expect(speak).toMatchObject({ text: 'Abri.' });
      expect(thinker.sent).toHaveLength(1);
      if (speak?.kind === 'speak') {
        raw.emit({ kind: 'spoken', speechId: speak.speechId, completed: true });
      }
      expect(rig.said()[0]).toMatchObject({ text: 'Abri.', cut: false, voiced: 5 });
      expect(thinker.sent.map((turn) => turn.text)).toEqual([
        'abre o relatório',
        'e manda por email',
      ]);
      expect(personLine(rig, 'e manda por email')?.outcome).toBe('done');
    },
  );

  it('thinking: a wake with nothing said after it goes back to the turn, and the answer that came meanwhile is spoken', () => {
    const { raw, thinker, rig, first } = working({ wakeByVoice: true });
    raw.emit({ kind: 'wake', phrase: 'ei Case', at: '' });
    thinker.emit({ kind: 'piece', turnId: first, text: 'Abri.' });
    rig.clock.advance(LISTEN_TIMEOUT_MS);
    expect(rig.state()).toBe('speaking');
    expect(rig.commands().findLast((command) => command.kind === 'speak')).toMatchObject({
      text: 'Abri.',
    });
    expect(rig.said()[0]).toMatchObject({ cut: false });
  });

  it.each(callsWhileItWorks)(
    'speaking: $call cuts the voice, the rest of the answer goes only to the caption, and the request is queued',
    ({ begin }) => {
      const { raw, thinker, rig, first, end } = working({ wakeByVoice: true });
      thinker.emit({ kind: 'piece', turnId: first, text: 'Abrindo. ' });
      expect(rig.state()).toBe('speaking');
      begin(rig, raw);
      expect(rig.kinds()).toContain('stop_speaking');
      raw.emit(heard('e manda por email'));
      expect(personLine(rig, 'e manda por email')?.outcome).toBe('open');
      end();
      expect(rig.said()[0]).toMatchObject({ text: 'Abrindo. Abri.', cut: true, outcome: 'done' });
      expect(rig.commands()).not.toContainEqual(expect.objectContaining({ text: 'Abri.' }));
      expect(thinker.sent.map((turn) => turn.text)).toEqual([
        'abre o relatório',
        'e manda por email',
      ]);
    },
  );

  it('muting hangs up the call mid-turn and drops what was waiting, even with the microphone already closed', () => {
    const { raw, thinker, rig, end } = working();
    raw.emit(heard('e manda por email'));
    rig.clock.advance(DEFAULT_ASSISTANT_SETTINGS.conversationIdleSeconds * 1000);
    rig.runtime.talk('tap');
    expect(rig.runtime.status()).toMatchObject({ conversation: 'asleep', muted: true });
    rig.runtime.setMuted(true);
    expect(rig.runtime.status()).toMatchObject({ conversation: 'asleep', microphoneOpen: false });
    expect(personLine(rig, 'e manda por email')?.outcome).toBe('canceled');
    end();
    expect(thinker.sent.map((turn) => turn.text)).toEqual(['abre o relatório']);
  });

  it('the mute route hangs up without ending the running turn: it shows thinking until the turn ends, then rests', () => {
    const { thinker, rig, end } = working();
    rig.runtime.setMuted(true);
    expect(rig.runtime.status()).toMatchObject({ conversation: 'asleep', state: 'thinking' });
    expect(thinker.interrupted).toEqual([]);
    end();
    expect(rig.state()).toBe('idle');
    expect(rig.said()[0]).toMatchObject({ text: 'Abri.', outcome: 'done', voiced: 0 });
  });

  it('while its own turn runs, the stop button stops the work: the voice stops, the turn is interrupted, what waited is dropped, and it rests', () => {
    const { raw, thinker, rig, first } = working();
    raw.emit(heard('e manda por email'));
    thinker.emit({ kind: 'piece', turnId: first, text: 'Abrindo. ' });
    expect(rig.runtime.status()).toMatchObject({ state: 'speaking', rootTurnRunning: true });
    rig.runtime.interruptRootTurn();
    expect(rig.kinds()).toContain('stop_speaking');
    expect(thinker.interrupted).toEqual([first]);
    expect(rig.runtime.status()).toMatchObject({ state: 'idle', rootTurnRunning: false });
    expect(rig.said()[0]).toMatchObject({ outcome: 'canceled' });
    expect(personLine(rig, 'e manda por email')?.outcome).toBe('canceled');
    thinker.emit({ kind: 'piece', turnId: first, text: 'Abri.' });
    thinker.emit({ kind: 'done', turnId: first, waitsForYou: false });
    expect(thinker.sent).toHaveLength(1);
    expect(rig.commands()).not.toContainEqual(expect.objectContaining({ text: 'Abri.' }));
  });

  it('while its own turn thinks in silence, the stop button still interrupts it and rests', () => {
    const { thinker, rig, first } = working();
    expect(rig.runtime.status()).toMatchObject({ state: 'thinking', rootTurnRunning: true });
    rig.runtime.interruptRootTurn();
    expect(thinker.interrupted).toEqual([first]);
    expect(rig.state()).toBe('idle');
  });

  it('once the turn is done and only its voice plays, the stop button only silences the voice', () => {
    const { raw, thinker, rig, first } = working();
    raw.emit(heard('e manda por email'));
    thinker.emit({ kind: 'piece', turnId: first, text: 'Abri.' });
    thinker.emit({ kind: 'done', turnId: first, waitsForYou: false });
    expect(rig.runtime.status()).toMatchObject({ state: 'speaking', rootTurnRunning: false });
    rig.runtime.interruptRootTurn();
    expect(rig.kinds()).toContain('stop_speaking');
    expect(thinker.interrupted).toEqual([]);
    expect(rig.state()).toBe('idle');
  });

  it('with nothing running, the stop button does nothing', () => {
    const thinker = manualBrain();
    const rig = bench({}, { voice: rawVoice(), brain: thinker.brain });
    const before = rig.commands().length;
    rig.runtime.interruptRootTurn();
    expect(rig.runtime.status()).toMatchObject({ state: 'idle', rootTurnRunning: false });
    expect(rig.commands()).toHaveLength(before);
    expect(thinker.interrupted).toEqual([]);
  });

  it('a turn that fails still sends what was waiting', () => {
    const { raw, thinker, first } = working();
    raw.emit(heard('e manda por email'));
    expect(thinker.sent).toHaveLength(1);
    thinker.emit({ kind: 'failed', turnId: first, reason: 'caiu' });
    expect(thinker.sent.at(-1)?.text).toBe('e manda por email');
  });

  it('in an open conversation the microphone keeps listening through the whole turn, not only the pause after the request', () => {
    const { rig } = working();
    const window = DEFAULT_ASSISTANT_SETTINGS.conversationIdleSeconds;
    const listening = () =>
      rig.commands().filter((command) => command.kind === 'follow_up' && command.seconds === window)
        .length;
    const before = listening();
    expect(before).toBeGreaterThan(0);
    rig.clock.advance(LONG);
    expect(listening()).toBeGreaterThan(before + 1);
    expect(rig.commands()).not.toContainEqual({ kind: 'follow_up', seconds: null });
  });

  it('the listening through the turn stops when the turn ends, and the window after the answer takes over', () => {
    const { rig, end } = working();
    const windowMs = DEFAULT_ASSISTANT_SETTINGS.conversationIdleSeconds * 1000;
    const followUps = (from: number) =>
      rig
        .commands()
        .slice(from)
        .filter((command) => command.kind === 'follow_up').length;
    const duringTheTurn = rig.commands().length;
    rig.clock.advance(windowMs);
    expect(followUps(duringTheTurn)).toBeGreaterThan(0);
    end();
    const afterTheEnd = rig.commands().length;
    rig.clock.advance(windowMs - 1);
    expect(followUps(afterTheEnd)).toBe(0);
  });
});

describe('what the person says while a project conversation is working', () => {
  const RUNNING = {
    folder: '/dev/shop',
    sessionId: 'session-1',
    terminalId: 'terminal-1',
    origin: 'running' as const,
    title: 'Corrige o frete',
    canType: true,
  };

  function working(overrides: Partial<AssistantSettings> = {}, project = RUNNING) {
    const raw = rawVoice();
    const thinker = manualBrain();
    const rig = bench(
      { projectRequestDelayMs: 0, ...overrides },
      { voice: raw, brain: thinker.brain },
    );
    rig.runtime.setProjectConversation(project);
    rig.runtime.talk('tap');
    raw.emit(heard('roda os testes'));
    rig.clock.advance(CONTINUE_WINDOW_MS + 1);
    return { raw, thinker, rig, first: thinker.last() };
  }

  function lineOf(rig: Bench, text: string) {
    return rig.captions().find((caption) => caption.role === 'person' && caption.text === text);
  }

  function lastSpoken(rig: Bench) {
    return rig.commands().findLast((command) => command.kind === 'speak');
  }

  it('the stop button never interrupts a project conversation turn: it only silences the voice, and the turn goes on', () => {
    const { thinker, rig, first } = working();
    thinker.emit({ kind: 'piece', turnId: first, text: 'Rodando. ' });
    expect(rig.runtime.status()).toMatchObject({ state: 'speaking', rootTurnRunning: false });
    rig.runtime.interruptRootTurn();
    expect(rig.kinds()).toContain('stop_speaking');
    expect(thinker.interrupted).toEqual([]);
    expect(rig.state()).toBe('thinking');
  });

  it('is typed at once, the running answer is still followed, and the line waits until Claude Code takes it', () => {
    const { raw, thinker, rig, first } = working();
    raw.emit(heard('e olha o lint'));
    expect(thinker.sent.map((turn) => turn.text)).toEqual(['roda os testes', 'e olha o lint']);
    expect(thinker.interrupted).toEqual([]);
    expect(lineOf(rig, 'e olha o lint')?.outcome).toBe('open');
    thinker.emit({ kind: 'piece', turnId: first, text: 'Os testes passaram.' });
    expect(lastSpoken(rig)).toMatchObject({ text: 'Os testes passaram.' });
    thinker.emit({ kind: 'done', turnId: first, waitsForYou: false });
    const speech = lastSpoken(rig);
    raw.emit({
      kind: 'spoken',
      speechId: speech?.kind === 'speak' ? speech.speechId : '',
      completed: true,
    });
    const typedAhead = thinker.last();
    thinker.emit({ kind: 'started', turnId: typedAhead, text: 'e olha o lint', source: 'voice' });
    expect(lineOf(rig, 'e olha o lint')?.outcome).toBe('done');
    expect(rig.state()).toBe('thinking');
    thinker.emit({ kind: 'piece', turnId: typedAhead, text: 'O lint passou.' });
    expect(lastSpoken(rig)).toMatchObject({ text: 'O lint passou.' });
  });

  it('a request Claude Code takes while the last answer is still being spoken opens when that speech ends, and its answer is spoken', () => {
    const { raw, thinker, rig, first } = working();
    raw.emit(heard('e olha o lint'));
    thinker.emit({ kind: 'piece', turnId: first, text: 'Os testes passaram.' });
    thinker.emit({ kind: 'done', turnId: first, waitsForYou: false });
    const lint = thinker.last();
    thinker.emit({ kind: 'started', turnId: lint, text: 'e olha o lint', source: 'voice' });
    thinker.emit({ kind: 'piece', turnId: lint, text: 'O lint passou.' });
    thinker.emit({ kind: 'done', turnId: lint, waitsForYou: false });
    expect(lineOf(rig, 'e olha o lint')?.outcome).toBe('done');
    expect(lastSpoken(rig)).toMatchObject({ text: 'Os testes passaram.' });
    const speech = lastSpoken(rig);
    raw.emit({
      kind: 'spoken',
      speechId: speech?.kind === 'speak' ? speech.speechId : '',
      completed: true,
    });
    expect(lastSpoken(rig)).toMatchObject({ text: 'O lint passou.' });
    expect(rig.captions().find((caption) => caption.id === lint)).toMatchObject({
      role: 'assistant',
      text: 'O lint passou.',
      outcome: 'done',
    });
  });

  it('a reply that closes with no text shows no caption at all, and one with text shows as before', () => {
    const { raw, thinker, rig, first } = working();
    raw.emit(heard('e olha o lint'));
    thinker.emit({ kind: 'done', turnId: first, waitsForYou: false });
    const lint = thinker.last();
    thinker.emit({ kind: 'started', turnId: lint, text: 'e olha o lint', source: 'voice' });
    thinker.emit({ kind: 'piece', turnId: lint, text: 'O lint passou.' });
    thinker.emit({ kind: 'done', turnId: lint, waitsForYou: false });
    const replies = rig.publishedCaptions().filter((caption) => caption.role === 'assistant');
    expect(replies.some((caption) => caption.id === first)).toBe(false);
    expect(replies.at(-1)).toMatchObject({ id: lint, text: 'O lint passou.', outcome: 'done' });
    expect(rig.state()).not.toBe('thinking');
  });

  it('with a delay, what is said while it works is shown for the delay first and then typed ahead', () => {
    const { raw, thinker, rig } = working({ projectRequestDelayMs: 3000 });
    raw.emit(heard('e olha o lint'));
    expect(rig.runtime.status().pendingRequest?.text).toBe('e olha o lint');
    expect(thinker.sent).toHaveLength(1);
    rig.clock.advance(3000);
    expect(thinker.sent.at(-1)?.text).toBe('e olha o lint');
    expect(thinker.interrupted).toEqual([]);
    expect(rig.runtime.status().pendingRequest).toBeNull();
    expect(lineOf(rig, 'e olha o lint')?.outcome).toBe('open');
  });

  it('an order to stop the work, said mid-turn, is typed into the terminal and the turn is not killed', () => {
    const { raw, thinker, rig } = working();
    raw.emit(heard('para o que está fazendo'));
    expect(thinker.sent.at(-1)?.text).toBe('para o que está fazendo');
    expect(thinker.interrupted).toEqual([]);
    expect(rig.state()).toBe('thinking');
  });

  it('a request typed ahead that never reaches the terminal shows as failed, and the running turn goes on', () => {
    const { raw, thinker, rig } = working();
    raw.emit(heard('e olha o lint'));
    thinker.emit({ kind: 'failed', turnId: thinker.last(), reason: 'não chegou' });
    expect(lineOf(rig, 'e olha o lint')?.outcome).toBe('failed');
    expect(rig.state()).toBe('thinking');
  });

  it('a turn cut short in Claude Code stops its voice at once, leaves thinking, and the next request runs as usual', () => {
    const { thinker, rig, first } = working();
    thinker.emit({ kind: 'piece', turnId: first, text: 'Rodando os testes agora. ' });
    expect(rig.state()).toBe('speaking');
    thinker.emit({ kind: 'done', turnId: first, waitsForYou: false, cut: true });
    expect(rig.kinds()).toContain('stop_speaking');
    expect(rig.state()).toBe('idle');
    expect(rig.captions().some((caption) => caption.outcome === 'failed')).toBe(false);
    const next = 'terminal-typed-2';
    thinker.emit({ kind: 'started', turnId: next, text: 'e olha o lint', source: 'typed' });
    expect(rig.state()).toBe('thinking');
    thinker.emit({ kind: 'piece', turnId: next, text: 'O lint passou.' });
    thinker.emit({ kind: 'done', turnId: next, waitsForYou: false });
    expect(rig.captions().find((caption) => caption.id === next)).toMatchObject({
      text: 'O lint passou.',
      outcome: 'done',
    });
  });

  it('a turn cut short before it said anything leaves thinking with no caption at all', () => {
    const { thinker, rig, first } = working();
    expect(rig.state()).toBe('thinking');
    thinker.emit({ kind: 'done', turnId: first, waitsForYou: false, cut: true });
    expect(rig.state()).toBe('idle');
    expect(rig.publishedCaptions().some((caption) => caption.id === first)).toBe(false);
  });

  it('a request typed ahead that the person takes back into the input shows as canceled, never as failed, and the running turn goes on', () => {
    const { raw, thinker, rig } = working();
    raw.emit(heard('e olha o lint'));
    thinker.emit({ kind: 'done', turnId: thinker.last(), waitsForYou: false, cut: true });
    expect(lineOf(rig, 'e olha o lint')?.outcome).toBe('canceled');
    expect(rig.state()).toBe('thinking');
  });

  it('while its terminal waits for the person the face waits instead of thinking, and thinks again when it goes on', () => {
    const { rig } = working();
    expect(rig.state()).toBe('thinking');
    rig.runtime.setProjectConversation({
      ...RUNNING,
      waitingInTerminal: true,
      waitingFor: 'permission',
    });
    expect(rig.runtime.status()).toMatchObject({
      state: 'waiting',
      projectConversation: { waitingFor: 'permission' },
    });
    rig.runtime.setProjectConversation({ ...RUNNING, waitingInTerminal: false, waitingFor: null });
    expect(rig.state()).toBe('thinking');
  });

  it('a wait in its terminal shows even with nothing running here', () => {
    const { thinker, rig, first } = working();
    thinker.emit({ kind: 'done', turnId: first, waitsForYou: false, cut: true });
    expect(rig.state()).toBe('idle');
    rig.runtime.setProjectConversation({
      ...RUNNING,
      waitingInTerminal: true,
      waitingFor: 'question',
    });
    expect(rig.state()).toBe('waiting');
  });

  it('a project conversation that cannot take text holds what is said until the turn ends', () => {
    const { raw, thinker, first } = working({}, { ...RUNNING, canType: false });
    raw.emit(heard('e olha o lint'));
    expect(thinker.sent).toHaveLength(1);
    thinker.emit({ kind: 'done', turnId: first, waitsForYou: false });
    expect(thinker.sent.at(-1)?.text).toBe('e olha o lint');
  });
});

describe('the voice follows the voice setting, never the call', () => {
  const PROJECT_AT_WORK = {
    folder: '/dev/shop',
    sessionId: 'session-1',
    terminalId: 'terminal-1',
    origin: 'running' as const,
    title: 'Corrige o frete',
    canType: true,
  };

  const hangUpBy = {
    'a tap': (rig: Bench) => {
      rig.runtime.talk('tap');
    },
    'a quick press': (rig: Bench) => {
      rig.runtime.talk('press');
      rig.clock.advance(TAP_MS - 50);
      rig.runtime.talk('release');
    },
  };

  function askedInTheCall(
    overrides: Partial<AssistantSettings> = {},
    project: typeof PROJECT_AT_WORK | null = null,
  ) {
    const raw = rawVoice();
    const thinker = manualBrain();
    const rig = bench(
      { projectRequestDelayMs: 0, ...overrides },
      { voice: raw, brain: thinker.brain },
    );
    if (project !== null) rig.runtime.setProjectConversation(project);
    rig.runtime.talk('tap');
    raw.emit(heard('abre o relatório'));
    rig.clock.advance(CONTINUE_WINDOW_MS + 1);
    return { raw, thinker, rig, first: thinker.last() };
  }

  function speechOf(rig: Bench, text: string) {
    return rig.commands().find((command) => command.kind === 'speak' && command.text === text);
  }

  function answerOf(rig: Bench, turnId: string) {
    return rig.said().find((caption) => caption.id === turnId);
  }

  it.each(Object.entries(hangUpBy))(
    'the answer of a turn hung up by %s while it thinks is spoken, with the call and the microphone closed',
    (_way, hangUp) => {
      const { raw, thinker, rig, first } = askedInTheCall();
      hangUp(rig);
      expect(rig.runtime.status()).toMatchObject({
        state: 'thinking',
        conversation: 'asleep',
        microphoneOpen: false,
        muted: true,
      });
      thinker.emit({ kind: 'piece', turnId: first, text: 'Abri o relatório.' });
      const speech = speechOf(rig, 'Abri o relatório.');
      expect(speech).toBeDefined();
      expect(rig.state()).toBe('speaking');
      thinker.emit({ kind: 'done', turnId: first, waitsForYou: false });
      raw.emit({
        kind: 'spoken',
        speechId: speech?.kind === 'speak' ? speech.speechId : '',
        completed: true,
      });
      expect(answerOf(rig, first)).toMatchObject({
        cut: false,
        voiced: 'Abri o relatório.'.length,
        outcome: 'done',
      });
      expect(rig.runtime.status()).toMatchObject({ state: 'idle', conversation: 'asleep' });
    },
  );

  it('the answer of a project conversation hung up while it works is spoken in the same way', () => {
    const { thinker, rig, first } = askedInTheCall({}, PROJECT_AT_WORK);
    hangUpBy['a quick press'](rig);
    thinker.emit({ kind: 'piece', turnId: first, text: 'Os testes passaram.' });
    expect(speechOf(rig, 'Os testes passaram.')).toBeDefined();
    expect(answerOf(rig, first)?.cut).toBe(false);
  });

  it('a closing phrase said while it thinks ends the call, and the answer is still spoken', () => {
    const { raw, thinker, rig, first } = askedInTheCall();
    raw.emit(heard('tchau'));
    expect(rig.runtime.status()).toMatchObject({ state: 'thinking', conversation: 'asleep' });
    thinker.emit({ kind: 'piece', turnId: first, text: 'Abri o relatório.' });
    expect(speechOf(rig, 'Abri o relatório.')).toBeDefined();
    expect(thinker.sent.map((turn) => turn.text)).toEqual(['abre o relatório']);
  });

  it('with the voice off, the answer after a hang-up is only on the screen', () => {
    const { thinker, rig, first } = askedInTheCall({ voiceOn: false });
    hangUpBy['a tap'](rig);
    thinker.emit({ kind: 'piece', turnId: first, text: 'Abri o relatório.' });
    expect(rig.kinds()).not.toContain('speak');
    expect(answerOf(rig, first)?.text).toBe('Abri o relatório.');
  });

  it.each(Object.entries(hangUpBy))(
    '%s that hangs up while it speaks lets the whole answer be spoken',
    (_way, hangUp) => {
      const rig = bench();
      askAndHearTheStory(rig);
      hangUp(rig);
      expect(rig.runtime.status()).toMatchObject({
        state: 'speaking',
        conversation: 'asleep',
        ducked: false,
      });
      rig.clock.advance(LONG);
      expect(rig.kinds()).not.toContain('stop_speaking');
      const [story] = rig.said();
      expect(story).toMatchObject({ cut: false, outcome: 'done' });
      expect(story?.voiced).toBe(story?.text.length);
    },
  );

  it('a tap that calls while it speaks opens the call and lets the answer go on', () => {
    const rig = bench();
    rig.runtime.talk('press');
    rig.voice.simulate({ kind: 'say', text: 'conta uma história', durationMs: 2000 });
    rig.clock.advance(TAP_MS + 100);
    rig.runtime.talk('release');
    rig.clock.advance(THINKING);
    expect(rig.state()).toBe('speaking');
    hangUpBy['a quick press'](rig);
    expect(rig.runtime.status()).toMatchObject({ state: 'speaking', conversation: 'open' });
    rig.clock.advance(LONG / 10);
    expect(rig.kinds()).not.toContain('stop_speaking');
    expect(rig.said()[0]?.cut).toBe(false);
  });

  it('the stop button still silences an answer spoken after a hang-up', () => {
    const { thinker, rig, first } = askedInTheCall();
    hangUpBy['a tap'](rig);
    thinker.emit({ kind: 'piece', turnId: first, text: 'Abri o relatório.' });
    rig.runtime.stopSpeaking();
    expect(rig.kinds()).toContain('stop_speaking');
    expect(answerOf(rig, first)?.cut).toBe(true);
  });

  it('turning the voice off while an answer is spoken after a hang-up stops that speech', () => {
    const { thinker, rig, first } = askedInTheCall();
    hangUpBy['a tap'](rig);
    thinker.emit({ kind: 'piece', turnId: first, text: 'Abri o relatório.' });
    rig.change({ voiceOn: false });
    expect(rig.kinds()).toContain('stop_speaking');
    thinker.emit({ kind: 'piece', turnId: first, text: ' E mandei.' });
    expect(speechOf(rig, ' E mandei.')).toBeUndefined();
  });
});

describe('speech said while it thinks, right before a hang-up', () => {
  const AUDIO_START = '2026-11-29T12:00:00.000Z';

  function thinkingWithThePersonSpeaking() {
    const raw = rawVoice();
    const thinker = manualBrain();
    const rig = bench({}, { voice: raw, brain: thinker.brain });
    rig.runtime.talk('tap');
    raw.emit(heard('abre o relatório'));
    rig.clock.advance(CONTINUE_WINDOW_MS + 1);
    raw.emit({ kind: 'speech_started', at: AUDIO_START, overlapsAssistant: false });
    expect(rig.runtime.status()).toMatchObject({ state: 'thinking', hearingWhileThinking: true });
    rig.runtime.talk('press');
    const pressedAt = rig.clock.now();
    rig.clock.advance(TAP_MS - 250);
    rig.runtime.talk('release');
    expect(rig.runtime.status()).toMatchObject({
      state: 'thinking',
      conversation: 'asleep',
      hearingWhileThinking: false,
    });
    return { raw, thinker, rig, first: thinker.last(), pressedAt };
  }

  it('is sent as the next message to the same conversation when the turn ends, and its answer is spoken', () => {
    const { raw, thinker, rig, first, pressedAt } = thinkingWithThePersonSpeaking();
    rig.clock.advance(2000);
    raw.emit(heardAt('olha a carinha que eu fiz', pressedAt));
    expect(
      rig.captions().find((caption) => caption.text === 'olha a carinha que eu fiz')?.outcome,
    ).toBe('open');
    thinker.emit({ kind: 'done', turnId: first, waitsForYou: false });
    expect(thinker.sent.map((turn) => turn.text)).toEqual([
      'abre o relatório',
      'olha a carinha que eu fiz',
    ]);
    thinker.emit({ kind: 'piece', turnId: thinker.last(), text: 'Que carinha boa.' });
    expect(rig.commands()).toContainEqual(
      expect.objectContaining({ kind: 'speak', text: 'Que carinha boa.' }),
    );
  });

  it('an empty transcript sends nothing', () => {
    const { raw, thinker, rig, first, pressedAt } = thinkingWithThePersonSpeaking();
    raw.emit(heardAt('', pressedAt));
    raw.emit({ kind: 'utterance_dropped', reason: 'little_voice' });
    thinker.emit({ kind: 'done', turnId: first, waitsForYou: false });
    expect(thinker.sent.map((turn) => turn.text)).toEqual(['abre o relatório']);
    expect(rig.heard()).toEqual(['abre o relatório']);
  });
});

describe('the face shows listening only once the capture delivers audio', () => {
  function reportingVoice(flowing: boolean) {
    const raw = rawVoice();
    const capture = { flowing };
    raw.voice.captureFlowing = () => capture.flowing;
    const flow = (next: boolean): void => {
      capture.flowing = next;
      raw.emit({ kind: 'capture_flowing', flowing: next });
    };
    return { raw, flow };
  }

  it('a press keeps the previous look until the first audio arrives, then shows listening', () => {
    const { raw, flow } = reportingVoice(false);
    const rig = bench({}, { voice: raw });
    expect(rig.state()).toBe('idle');
    rig.runtime.talk('press');
    expect(rig.runtime.status()).toMatchObject({ state: 'idle', talk: 'hold' });
    expect(rig.statuses.map((status) => status.state)).not.toContain('listening');
    flow(true);
    expect(rig.state()).toBe('listening');
    expect(rig.statuses.at(-1)).toMatchObject({ state: 'listening', talk: 'hold' });
  });

  it('a press while the capture already delivers audio shows listening at once', () => {
    const { raw } = reportingVoice(true);
    const rig = bench({}, { voice: raw });
    rig.runtime.talk('press');
    expect(rig.state()).toBe('listening');
  });

  it('a capture that stops while listening goes back to the previous look until audio flows again', () => {
    const { raw, flow } = reportingVoice(true);
    const rig = bench({}, { voice: raw });
    rig.runtime.talk('press');
    expect(rig.state()).toBe('listening');
    flow(false);
    expect(rig.state()).toBe('idle');
    flow(true);
    expect(rig.state()).toBe('listening');
  });

  it('a pipeline that does not report its capture shows listening at the press, as before', () => {
    const raw = rawVoice();
    const rig = bench({}, { voice: raw });
    rig.runtime.talk('press');
    expect(rig.state()).toBe('listening');
  });
});

describe('a spoken request left in the Claude Code input box for review', () => {
  const DELAY = 3000;
  const PROJECT = {
    folder: '/dev/shop',
    sessionId: 'session-1',
    terminalId: 'terminal-1',
    origin: 'running' as const,
    title: 'Corrige o frete',
    canType: true,
  };

  function placingBrain({ canPlace = true }: { canPlace?: boolean } = {}) {
    const thinker = manualBrain();
    const placed: BrainDraft[] = [];
    const settle: ((outcome: PlaceOutcome) => void)[] = [];
    const brain: Brain = {
      ...thinker.brain,
      canPlace: () => canPlace,
      place: (draft) => {
        placed.push(draft);
        return new Promise((resolve) => settle.push(resolve));
      },
    };
    return { ...thinker, brain, placed, settle };
  }

  function reviewing(overrides: Partial<AssistantSettings> = {}, canPlace = true) {
    const raw = rawVoice();
    const thinker = placingBrain({ canPlace });
    const rig = bench(
      { projectRequestDelayMs: DELAY, reviewBeforeSending: true, ...overrides },
      { voice: raw, brain: thinker.brain },
    );
    rig.runtime.setProjectConversation(PROJECT);
    rig.runtime.talk('tap');
    return { raw, thinker, rig };
  }

  it('is placed without a turn, a thinking face, a preview or a countdown, and nothing is sent', () => {
    const { raw, thinker, rig } = reviewing();
    raw.emit(heard('corrige o frete'));
    expect(thinker.placed).toEqual([expect.objectContaining({ text: 'corrige o frete' })]);
    expect(rig.runtime.status()).toMatchObject({ state: 'idle', pendingRequest: null });
    rig.clock.advance(LONG);
    expect(thinker.sent).toEqual([]);
    expect(rig.statuses.every((status) => status.pendingRequest === null)).toBe(true);
    expect(rig.statuses.some((status) => status.state === 'thinking')).toBe(false);
    expect(rig.captions()).toEqual([]);
  });

  it('off, the same request shows the preview with its countdown and goes by itself', () => {
    const { raw, thinker, rig } = reviewing({ reviewBeforeSending: false });
    raw.emit(heard('corrige o frete'));
    expect(thinker.placed).toEqual([]);
    expect(rig.runtime.status().pendingRequest).toMatchObject({ text: 'corrige o frete' });
    rig.clock.advance(DELAY);
    expect(thinker.sent.map((turn) => turn.text)).toEqual(['corrige o frete']);
  });

  it('on, but with nowhere to type it, behaves as off', () => {
    const { raw, thinker, rig } = reviewing({}, false);
    raw.emit(heard('corrige o frete'));
    expect(thinker.placed).toEqual([]);
    expect(rig.runtime.status().pendingRequest).toMatchObject({ text: 'corrige o frete' });
  });

  it('a second sentence before any submit is placed after a space, and a submit starts over', () => {
    const { raw, thinker } = reviewing();
    raw.emit(heard('corrige o frete'));
    raw.emit(heard('de São Paulo'));
    thinker.emit({ kind: 'started', turnId: 'typed-1', text: 'x', source: 'typed' });
    thinker.emit({ kind: 'done', turnId: 'typed-1', waitsForYou: false });
    raw.emit(heard('roda os testes'));
    expect(thinker.placed.map((draft) => draft.text)).toEqual([
      'corrige o frete',
      ' de São Paulo',
      'roda os testes',
    ]);
  });

  it('the submit the person makes later is followed as a normal turn and spoken', () => {
    const { raw, thinker, rig } = reviewing();
    raw.emit(heard('corrige o frete'));
    thinker.emit({
      kind: 'started',
      turnId: 'typed-1',
      text: 'corrige o frete de SP',
      source: 'typed',
    });
    expect(rig.state()).toBe('thinking');
    expect(rig.heard()).toEqual(['corrige o frete de SP']);
    thinker.emit({ kind: 'piece', turnId: 'typed-1', text: 'Corrigido.' });
    expect(rig.commands()).toContainEqual(
      expect.objectContaining({ kind: 'speak', text: 'Corrigido.' }),
    );
  });

  it('a draft that never reached the box leaves a failed line', async () => {
    const { raw, thinker, rig } = reviewing();
    raw.emit(heard('corrige o frete'));
    thinker.settle[0]?.('failed');
    await Promise.resolve();
    expect(rig.captions()).toEqual([
      expect.objectContaining({ role: 'person', text: 'corrige o frete', outcome: 'failed' }),
    ]);
  });

  it('a draft that reached the box leaves no line', async () => {
    const { raw, thinker, rig } = reviewing();
    raw.emit(heard('corrige o frete'));
    thinker.settle[0]?.('placed');
    await Promise.resolve();
    expect(rig.captions()).toEqual([]);
  });

  it('said while the conversation works, it is placed and the running turn goes on', () => {
    const { raw, thinker, rig } = reviewing({
      projectRequestDelayMs: 0,
      reviewBeforeSending: false,
    });
    raw.emit(heard('roda os testes'));
    const first = thinker.last();
    rig.clock.advance(CONTINUE_WINDOW_MS + 1);
    rig.change({ reviewBeforeSending: true });
    raw.emit(heard('e olha o lint'));
    expect(thinker.placed.map((draft) => draft.text)).toEqual(['e olha o lint']);
    expect(thinker.sent.map((turn) => turn.turnId)).toEqual([first]);
    expect(rig.state()).toBe('thinking');
    thinker.emit({ kind: 'piece', turnId: first, text: 'Os testes passaram.' });
    expect(rig.commands()).toContainEqual(
      expect.objectContaining({ kind: 'speak', text: 'Os testes passaram.' }),
    );
  });

  it('an answer to a notice still goes to the assistant', () => {
    const { raw, thinker, rig } = reviewing({ projectRequestDelayMs: 0 });
    thinker.emit({ kind: 'piece', turnId: 'notice-1', text: 'O build quebrou.' });
    thinker.emit({ kind: 'done', turnId: 'notice-1', waitsForYou: false, notice: true });
    const speech = rig.commands().findLast((command) => command.kind === 'speak');
    raw.emit({
      kind: 'spoken',
      speechId: speech?.kind === 'speak' ? speech.speechId : '',
      completed: true,
    });
    raw.emit(heard('pode tentar de novo'));
    expect(thinker.placed).toEqual([]);
    expect(thinker.sent).toEqual([
      expect.objectContaining({ text: 'pode tentar de novo', answersNotice: 'notice-1' }),
    ]);
  });
});
