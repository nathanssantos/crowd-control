import {
  type AssistantCaption,
  type AssistantSettings,
  type AssistantSpeech,
  type AssistantStatus,
  DEFAULT_ASSISTANT_SETTINGS,
} from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import type {
  Brain,
  MicrophoneUtterance,
  PersonaForTurn,
  VoiceCommand,
  VoiceEvent,
  VoicePipeline,
} from './ports.ts';
import {
  createAssistantRuntime,
  HOURS_CHECK_MS,
  LISTEN_TIMEOUT_MS,
  NOISE_GRACE_MS,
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
  const levels: { input: number; output: number }[] = [];
  const speechAsked: AssistantSpeech[] = [];
  const runtime = createAssistantRuntime({
    voice,
    brain,
    settings: () => settings,
    persona: () => persona,
    clock,
    newId: sequentialIds('turn'),
    onStatus: (status) => statuses.push(status),
    onCaption: (caption) => captions.set(caption.id, caption),
    onLevels: (frame) => levels.push(frame),
    ...(parts.take === undefined ? {} : { takeUtterance: parts.take }),
    requestSpeech: (speech) => {
      speechAsked.push(speech);
      settings = { ...settings, speech };
      runtime.settingsChanged();
    },
  });
  runtime.start();
  const commands = () => (parts.voice ? parts.voice.voice.commands() : scriptedVoice.commands());
  return {
    clock,
    runtime,
    voice: scriptedVoice,
    statuses,
    levels,
    speechAsked,
    state: () => runtime.status().state,
    commands,
    kinds: () => commands().map((command) => command.kind),
    captions: () => [...captions.values()],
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
    rig.runtime.setMuted(true);
    expect(rig.runtime.status().muted).toBe(false);
  });
});

describe('push-to-talk', () => {
  it('with the call by voice off, nothing listens in the background', () => {
    const rig = bench();
    expect(rig.state()).toBe('idle');
    expect(rig.runtime.status().microphoneOpen).toBe(false);
    expect(rig.kinds()).not.toContain('open_microphone');
    expect(rig.commands()).toContainEqual({
      kind: 'wake_by_voice',
      enabled: false,
      phrases: ['ei Case', 'ô Case'],
    });
  });

  it('a tap opens the microphone, the phrase goes to the caption and the answer is spoken', () => {
    const rig = bench();
    expect(rig.runtime.talk('tap')).toBe('accepted');
    expect(rig.runtime.status()).toMatchObject({ state: 'listening', microphoneOpen: true });
    expect(rig.say('oi')).toBe(true);
    expect(rig.heard()).toEqual(['oi']);
    expect(rig.state()).toBe('thinking');
    rig.clock.advance(THINKING);
    expect(rig.state()).toBe('speaking');
    expect(rig.commands()).toContainEqual({
      kind: 'speak',
      speechId: 'turn-2',
      text: 'Ouvi: oi.',
      voice: 'pm_alex',
    });
    rig.clock.advance(LONG);
    expect(rig.state()).toBe('idle');
    expect(rig.said()).toEqual([
      expect.objectContaining({ text: 'Ouvi: oi.', voiced: 9, cut: false, outcome: 'done' }),
    ]);
    expect(rig.runtime.status().microphoneOpen).toBe(false);
  });

  it('holding the button listens while held, and the release sends what was said', () => {
    const rig = bench();
    rig.runtime.talk('press');
    rig.voice.simulate({ kind: 'say', text: 'oi', durationMs: 2000 });
    rig.clock.advance(TAP_MS + 100);
    expect(rig.runtime.status()).toMatchObject({ state: 'listening', talk: 'hold' });
    rig.runtime.talk('release');
    expect(rig.heard()).toEqual(['oi']);
    expect(rig.runtime.status()).toMatchObject({ state: 'thinking', talk: 'none' });
  });

  it('a release with nobody speaking closes the microphone at once', () => {
    const rig = bench();
    rig.runtime.talk('press');
    rig.clock.advance(TAP_MS + 100);
    rig.runtime.talk('release');
    expect(rig.runtime.status()).toMatchObject({
      state: 'listening',
      talk: 'none',
      microphoneOpen: false,
    });
  });

  it('a release right after the press keeps listening, as a tap, until a second tap', () => {
    const rig = bench();
    rig.runtime.talk('press');
    rig.clock.advance(TAP_MS - 50);
    rig.runtime.talk('release');
    expect(rig.runtime.status()).toMatchObject({ state: 'listening', talk: 'tap' });
    rig.runtime.talk('tap');
    expect(rig.runtime.status()).toMatchObject({ talk: 'none', microphoneOpen: false });
  });

  it('a release without a press changes nothing', () => {
    const rig = bench();
    rig.runtime.talk('release');
    expect(rig.state()).toBe('idle');
  });

  it('a tap with nobody speaking gives up after a while', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.clock.advance(LISTEN_TIMEOUT_MS - 1);
    expect(rig.state()).toBe('listening');
    rig.clock.advance(1);
    expect(rig.state()).toBe('idle');
  });

  it('speech keeps a tap listening, and the wait starts again when the speech ends', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.voice.simulate({ kind: 'noise', durationMs: LISTEN_TIMEOUT_MS });
    rig.clock.advance(LISTEN_TIMEOUT_MS);
    expect(rig.state()).toBe('listening');
    rig.clock.advance(LISTEN_TIMEOUT_MS);
    expect(rig.state()).toBe('idle');
  });

  it('a held button keeps listening however long it is held', () => {
    const rig = bench();
    rig.runtime.talk('press');
    rig.clock.advance(LONG);
    expect(rig.state()).toBe('listening');
  });

  it('a release that brings no phrase goes back to idle after the wait for the transcription', () => {
    const rig = bench();
    rig.runtime.talk('press');
    rig.clock.advance(TAP_MS);
    rig.runtime.talk('release');
    rig.clock.advance(TRANSCRIPTION_GRACE_MS);
    expect(rig.state()).toBe('idle');
  });

  it('the push-to-talk key of the helper works like the button', () => {
    const rig = bench();
    rig.voice.simulate({ kind: 'key', pressed: true });
    expect(rig.runtime.status()).toMatchObject({ state: 'listening', talk: 'hold' });
    rig.clock.advance(TAP_MS);
    rig.voice.simulate({ kind: 'key', pressed: false });
    expect(rig.runtime.status().talk).toBe('none');
  });

  it('pressing while it speaks silences it, and the rest of the answer goes to the caption', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.runtime.talk('press');
    expect(rig.kinds()).toContain('stop_speaking');
    expect(rig.state()).toBe('listening');
    rig.clock.advance(LONG);
    expect(rig.said()[0]).toMatchObject({ cut: true, outcome: 'done' });
    expect(rig.said()[0]?.text).toContain('O resto da história');
  });
});

describe('mute', () => {
  it('mute closes the microphone and blocks push-to-talk until it is lifted', () => {
    const rig = bench({ wakeByVoice: true });
    expect(rig.runtime.status().microphoneOpen).toBe(true);
    rig.runtime.setMuted(true);
    expect(rig.runtime.status()).toMatchObject({
      state: 'muted',
      muted: true,
      microphoneOpen: false,
    });
    expect(rig.commands()).toContainEqual({ kind: 'mute', muted: true });
    expect(rig.runtime.talk('tap')).toBe('muted');
    expect(rig.state()).toBe('muted');
    rig.runtime.setMuted(true);
    rig.runtime.setMuted(false);
    expect(rig.runtime.status()).toMatchObject({ state: 'idle', microphoneOpen: true });
    expect(rig.runtime.talk('tap')).toBe('accepted');
  });

  it('mute while it speaks cuts the voice, and the rest goes to the caption', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.runtime.setMuted(true);
    expect(rig.kinds()).toContain('stop_speaking');
    rig.clock.advance(LONG);
    expect(rig.kinds().filter((kind) => kind === 'speak')).toHaveLength(1);
    expect(rig.said()[0]?.text).toContain('O resto da história');
    expect(rig.state()).toBe('muted');
  });
});

describe('the call by voice', () => {
  it('on: the microphone listens for the phrases, with the name inside', () => {
    const rig = bench({ wakeByVoice: true });
    expect(rig.runtime.status().microphoneOpen).toBe(true);
    expect(rig.commands()).toContainEqual({
      kind: 'wake_by_voice',
      enabled: true,
      phrases: ['ei Case', 'ô Case'],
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
      phrases: ['ei Plex', 'ô Plex'],
    });
  });

  it('turning it off while it listens after a wake ends the listening at once', () => {
    const rig = bench({ wakeByVoice: true });
    rig.voice.simulate({ kind: 'wake' });
    rig.change({ wakeByVoice: false });
    expect(rig.runtime.status()).toMatchObject({ state: 'idle', microphoneOpen: false });
  });

  it('turning it off keeps a push that is listening', () => {
    const rig = bench({ wakeByVoice: true });
    rig.runtime.talk('tap');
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
    rig.runtime.talk('tap');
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
    expect(rig.runtime.talk('tap')).toBe('accepted');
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

  it('"para" stops the voice, the rest of the answer goes to the caption, and the work goes on', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.say('para', 500);
    expect(rig.kinds()).toContain('stop_speaking');
    expect(rig.runtime.status()).toMatchObject({ state: 'idle', ducked: false });
    expect(rig.heard()).toEqual(['conta uma história', 'para']);
    const spokenBeforeTheStop = rig.kinds().filter((kind) => kind === 'speak').length;
    rig.clock.advance(LONG);
    const answer = rig.said()[0];
    expect(answer).toMatchObject({ cut: true, outcome: 'done', voiced: 0 });
    expect(answer?.text).toContain('O resto da história ficava escrito na tela');
    expect(rig.kinds().filter((kind) => kind === 'speak')).toHaveLength(spokenBeforeTheStop);
  });

  it('the stop phrases are matched with accents and case folded', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.say('SILENCIO!', 300);
    expect(rig.state()).toBe('idle');
  });

  it('a wake phrase said over the voice stops it too', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.say('Ei, Case', 300);
    expect(rig.state()).toBe('idle');
    expect(rig.kinds()).toContain('stop_speaking');
  });

  it('a wake by voice while it speaks stops the voice and listens', () => {
    const rig = bench({ wakeByVoice: true });
    askAndHearTheStory(rig);
    rig.voice.simulate({ kind: 'wake' });
    expect(rig.state()).toBe('listening');
    expect(rig.kinds()).toContain('stop_speaking');
  });

  it('"cancela" stops the voice and interrupts the brain', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.say('cancela', 300);
    rig.clock.advance(LONG);
    const answer = rig.said()[0];
    expect(answer).toMatchObject({ outcome: 'canceled', cut: true });
    expect(answer?.text).not.toContain('O resto da história');
    expect(rig.state()).toBe('idle');
  });

  it('"fica quieto" turns the silent mode on: the next answer is only on the screen', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.say('fica quieto', 300);
    expect(rig.speechAsked).toEqual(['silent']);
    const spokenBeforeTheSilence = rig.kinds().filter((kind) => kind === 'speak').length;
    rig.runtime.talk('tap');
    rig.say('oi');
    rig.clock.advance(LONG);
    expect(rig.said().at(-1)).toMatchObject({ text: 'Ouvi: oi.', voiced: 0, outcome: 'done' });
    expect(rig.kinds().filter((kind) => kind === 'speak')).toHaveLength(spokenBeforeTheSilence);
    expect(rig.statuses.map((status) => status.state).slice(-2)).toEqual(['thinking', 'idle']);
  });

  it('asking for the voice back turns the silent mode off', () => {
    const rig = bench({ speech: 'silent' });
    rig.runtime.talk('tap');
    rig.say('pode falar');
    expect(rig.speechAsked).toEqual(['voice']);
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

  it('a new request over the voice stops it and asks the brain again', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.say('qual o seu humor', 300);
    expect(rig.said()[0]).toMatchObject({ outcome: 'canceled', cut: true });
    rig.clock.advance(THINKING);
    expect(rig.said()[1]?.text).toContain('Humor em 75');
  });

  it('"para" while it still thinks keeps the answer on the screen only', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.say('oi');
    rig.runtime.talk('tap');
    rig.say('para');
    rig.clock.advance(LONG);
    expect(rig.said()[0]).toMatchObject({ text: 'Ouvi: oi.', cut: true, voiced: 0 });
    expect(rig.kinds()).not.toContain('speak');
  });

  it('the stop button silences it the same way', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.runtime.stopSpeaking();
    expect(rig.state()).toBe('idle');
    rig.clock.advance(LONG);
    expect(rig.said()[0]).toMatchObject({ cut: true });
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
    rig.runtime.talk('tap');
    rig.runtime.stopSpeaking();
    expect(rig.state()).toBe('listening');
  });

  it('switching to silent mode in the settings while it speaks cuts the voice', () => {
    const rig = bench();
    askAndHearTheStory(rig);
    rig.change({ speech: 'silent' });
    expect(rig.state()).toBe('idle');
    expect(rig.kinds()).toContain('stop_speaking');
  });

  it('a stop phrase removed from the settings no longer stops it', () => {
    const rig = bench({ stopPhrases: ['chega'] });
    askAndHearTheStory(rig);
    rig.say('para', 300);
    expect(rig.said()[0]).toMatchObject({ outcome: 'canceled' });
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

  it('an answer that asks something waits for the person, and the next tap listens', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.say('me faz uma pergunta');
    rig.clock.advance(LONG);
    expect(rig.state()).toBe('waiting');
    expect(rig.runtime.status().microphoneOpen).toBe(true);
    rig.say('pode');
    expect(rig.state()).toBe('thinking');
  });

  it('a stop phrase while it waits ends the conversation', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.say('me faz uma pergunta');
    rig.clock.advance(LONG);
    rig.say('chega');
    expect(rig.state()).toBe('idle');
  });

  it('asking for the voice back while it waits leaves the wait', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.say('me faz uma pergunta');
    rig.clock.advance(LONG);
    rig.say('pode falar');
    expect(rig.state()).toBe('idle');
  });

  it('an answer cut before it asked does not wait', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.say('me faz uma pergunta');
    rig.runtime.talk('tap');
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

describe('the levels and the lifetime', () => {
  it('the sound levels reach the listener and never the status', () => {
    const rig = bench();
    rig.runtime.talk('tap');
    rig.clock.advance(100);
    expect(rig.levels.length).toBeGreaterThan(0);
    const statusesBefore = rig.statuses.length;
    rig.clock.advance(1000);
    expect(rig.statuses.length).toBe(statusesBefore);
  });

  it('a status is published only when it changes', () => {
    const rig = bench();
    const count = rig.statuses.length;
    rig.runtime.settingsChanged();
    rig.runtime.stopSpeaking();
    expect(rig.statuses.length).toBe(count);
  });

  it('after dispose, nothing from the pipeline reaches it', () => {
    const raw = rawVoice();
    const rig = bench({}, { voice: raw });
    rig.runtime.dispose();
    raw.emit({ kind: 'push_to_talk', pressed: true });
    expect(rig.state()).toBe('idle');
  });
});
