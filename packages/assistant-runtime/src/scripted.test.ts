import { LEVELS_BAND_COUNT } from '@crowd-control/protocol';
import type { BrainEvent, VoiceEvent } from './ports.ts';
import { describe, expect, it } from 'vitest';
import { createScriptedBrain, createScriptedVoice } from './scripted.ts';
import { manualClock, sequentialIds } from './testing.ts';

const PERSONA = { prompt: 'Você é Case.', honesty: 90, humor: 75 };

function voiceBench() {
  const clock = manualClock();
  const voice = createScriptedVoice({ clock, newId: sequentialIds('heard') });
  const events: VoiceEvent[] = [];
  const stop = voice.listen((event) => events.push(event));
  const levels = () => events.flatMap((event) => (event.kind === 'levels' ? [event] : []));
  return { clock, voice, events, stop, levels };
}

function brainBench() {
  const clock = manualClock();
  const brain = createScriptedBrain({ clock });
  const events: BrainEvent[] = [];
  brain.listen((event) => events.push(event));
  const ask = (text: string) => {
    brain.send({ turnId: 't', text, name: 'Case', model: 'opus', persona: PERSONA });
  };
  return { clock, brain, events, ask };
}

describe('the scripted voice pipeline', () => {
  it('hears nothing with the microphone closed', () => {
    const { voice } = voiceBench();
    expect(voice.simulate({ kind: 'say', text: 'oi' })).toEqual({ heard: false });
    expect(voice.simulate({ kind: 'noise' })).toEqual({ heard: false });
    expect(voice.simulate({ kind: 'wake' })).toEqual({ heard: false });
  });

  it('a wake needs the call by voice turned on, and reports the first phrase', () => {
    const { voice, events } = voiceBench();
    voice.send({ kind: 'open_microphone', glossary: [] });
    expect(voice.simulate({ kind: 'wake' }).heard).toBe(false);
    voice.send({ kind: 'wake_by_voice', enabled: true, phrases: ['ei Case'] });
    expect(voice.simulate({ kind: 'wake' }).heard).toBe(true);
    expect(events).toContainEqual(expect.objectContaining({ kind: 'wake', phrase: 'ei Case' }));
  });

  it('a phrase is speech that starts, ends and then arrives as an utterance', () => {
    const { voice, events, clock } = voiceBench();
    voice.send({ kind: 'open_microphone', glossary: [] });
    voice.simulate({ kind: 'say', text: 'oi', durationMs: 500 });
    clock.advance(500);
    expect(events.filter((event) => event.kind !== 'levels').map((event) => event.kind)).toEqual([
      'speech_started',
      'speech_ended',
      'utterance',
    ]);
  });

  it('closing the microphone ends the phrase there, and what was captured arrives at once', () => {
    const { voice, events, clock } = voiceBench();
    voice.send({ kind: 'open_microphone', glossary: [] });
    voice.simulate({ kind: 'say', text: 'oi', durationMs: 5000 });
    clock.advance(1000);
    voice.send({ kind: 'close_microphone' });
    expect(events.filter((event) => event.kind === 'utterance')).toHaveLength(1);
    clock.advance(5000);
    expect(events.filter((event) => event.kind === 'utterance')).toHaveLength(1);
  });

  it('speech over its own voice is reported as overlapping', () => {
    const { voice, events, clock } = voiceBench();
    voice.send({ kind: 'open_microphone', glossary: [] });
    voice.send({ kind: 'speak', speechId: 's1', text: 'uma frase longa', voice: 'v' });
    voice.simulate({ kind: 'say', text: 'para', durationMs: 200 });
    clock.advance(200);
    expect(events).toContainEqual(
      expect.objectContaining({ kind: 'speech_started', overlapsAssistant: true }),
    );
    const heard = events.flatMap((event) => (event.kind === 'utterance' ? [event.utterance] : []));
    expect(heard).toEqual([
      expect.objectContaining({ text: 'para', overlapsAssistantSpeech: true }),
    ]);
  });

  it('speaks one text after the other and reports each one', () => {
    const { voice, events, clock } = voiceBench();
    voice.send({ kind: 'speak', speechId: 's1', text: 'um', voice: 'v' });
    voice.send({ kind: 'speak', speechId: 's2', text: 'dois', voice: 'v' });
    clock.advance(1000 * 10);
    expect(events.filter((event) => event.kind === 'spoken')).toEqual([
      { kind: 'spoken', speechId: 's1', completed: true },
      { kind: 'spoken', speechId: 's2', completed: true },
    ]);
  });

  it('stopping reports the current text and the queued ones as not completed', () => {
    const { voice, events } = voiceBench();
    voice.send({ kind: 'speak', speechId: 's1', text: 'um', voice: 'v' });
    voice.send({ kind: 'speak', speechId: 's2', text: 'dois', voice: 'v' });
    voice.send({ kind: 'stop_speaking' });
    expect(events.filter((event) => event.kind === 'spoken')).toEqual([
      { kind: 'spoken', speechId: 's1', completed: false },
      { kind: 'spoken', speechId: 's2', completed: false },
    ]);
  });

  it('the levels follow the microphone and the voice, and the voice is lower when ducked', () => {
    const { voice, clock, levels } = voiceBench();
    voice.send({ kind: 'open_microphone', glossary: [] });
    clock.advance(200);
    expect(levels().every((frame) => frame.output === 0 && frame.input > 0)).toBe(true);
    voice.send({ kind: 'close_microphone' });
    voice.send({ kind: 'speak', speechId: 's1', text: 'uma frase bem longa', voice: 'v' });
    const start = levels().length;
    clock.advance(500);
    const loud = levels().slice(start);
    expect(loud.every((frame) => frame.input === 0 && frame.output > 0)).toBe(true);
    voice.send({ kind: 'duck', ducked: true });
    const ducked = levels().length;
    clock.advance(500);
    const quiet = levels().slice(ducked);
    expect(Math.max(...quiet.map((frame) => frame.output))).toBeLessThan(
      Math.max(...loud.map((frame) => frame.output)),
    );
  });

  it('the volume scales the level of its voice', () => {
    const { voice, clock, levels } = voiceBench();
    voice.send({ kind: 'speak', speechId: 's1', text: 'uma frase bem longa', voice: 'v' });
    clock.advance(500);
    const full = Math.max(...levels().map((frame) => frame.output));
    voice.send({ kind: 'volume', volume: 0.25 });
    const start = levels().length;
    clock.advance(500);
    expect(
      Math.max(
        ...levels()
          .slice(start)
          .map((frame) => frame.output),
      ),
    ).toBeLessThan(full / 2);
  });

  it('the person speaking raises the input level above the room', () => {
    const { voice, clock, levels } = voiceBench();
    voice.send({ kind: 'open_microphone', glossary: [] });
    clock.advance(300);
    const room = Math.max(...levels().map((frame) => frame.input));
    voice.simulate({ kind: 'say', text: 'oi', durationMs: 600 });
    const start = levels().length;
    clock.advance(600);
    expect(
      Math.max(
        ...levels()
          .slice(start)
          .map((frame) => frame.input),
      ),
    ).toBeGreaterThan(room);
  });

  it('with the microphone closed and nothing to say, the levels stop after a last silent frame', () => {
    const { voice, clock, levels } = voiceBench();
    voice.send({ kind: 'open_microphone', glossary: [] });
    clock.advance(100);
    voice.send({ kind: 'close_microphone' });
    clock.advance(100);
    const count = levels().length;
    clock.advance(1000);
    expect(levels()).toHaveLength(count);
    expect(levels().at(-1)).toEqual({
      kind: 'levels',
      input: 0,
      output: 0,
      inputBands: Array.from({ length: LEVELS_BAND_COUNT }, () => 0),
      outputBands: Array.from({ length: LEVELS_BAND_COUNT }, () => 0),
    });
  });

  it('the bands are zeros in a quiet room and light up when someone speaks', () => {
    const { voice, clock, levels } = voiceBench();
    voice.send({ kind: 'open_microphone', glossary: [] });
    clock.advance(300);
    const room = levels();
    expect(room.every((frame) => frame.inputBands?.length === LEVELS_BAND_COUNT)).toBe(true);
    expect(room.every((frame) => frame.inputBands?.every((band) => band === 0))).toBe(true);
    voice.simulate({ kind: 'say', text: 'oi', durationMs: 600 });
    const start = levels().length;
    clock.advance(600);
    const speaking = levels().slice(start);
    expect(
      speaking.some((frame) => (frame.inputBands ?? []).filter((band) => band > 0.1).length >= 12),
    ).toBe(true);
  });

  it('the voice moves many output bands, the same way every run', () => {
    const run = () => {
      const { voice, clock, levels } = voiceBench();
      voice.send({ kind: 'speak', speechId: 's1', text: 'uma frase bem longa', voice: 'v' });
      clock.advance(600);
      return levels().map((frame) => frame.outputBands ?? []);
    };
    const bands = run();
    const moving = Array.from({ length: LEVELS_BAND_COUNT }, (_, band) => band).filter((band) => {
      const values = bands.map((frame) => frame[band] ?? 0);
      return Math.max(...values) - Math.min(...values) > 0.2;
    });
    expect(moving.length).toBeGreaterThanOrEqual(12);
    expect(bands.every((frame) => frame.every((band) => band >= 0 && band <= 1))).toBe(true);
    expect(run()).toEqual(bands);
  });

  it('passes on what another process does with the microphone and the key', () => {
    const { voice, events, stop } = voiceBench();
    voice.simulate({ kind: 'microphone_taken', by: 'Teams' });
    voice.simulate({ kind: 'microphone_released' });
    voice.simulate({ kind: 'key', pressed: true });
    voice.send({ kind: 'mute', muted: true });
    stop();
    voice.simulate({ kind: 'key', pressed: false });
    expect(events).toEqual([
      { kind: 'microphone_taken', by: 'Teams' },
      { kind: 'microphone_released' },
      { kind: 'push_to_talk', pressed: true },
    ]);
    expect(voice.commands()).toEqual([{ kind: 'mute', muted: true }]);
  });
});

describe('the scripted brain', () => {
  it('repeats what it heard, after thinking a little', () => {
    const { clock, events, ask } = brainBench();
    ask('oi');
    clock.advance(599);
    expect(events).toEqual([]);
    clock.advance(1);
    expect(events).toEqual([{ kind: 'piece', turnId: 't', text: 'Ouvi: oi.' }]);
    clock.advance(250);
    expect(events.at(-1)).toEqual({ kind: 'done', turnId: 't', waitsForYou: false });
  });

  it('tells a story in pieces', () => {
    const { clock, events, ask } = brainBench();
    ask('conta uma história');
    clock.advance(1000 * 10);
    expect(events.filter((event) => event.kind === 'piece')).toHaveLength(4);
  });

  it('thinks slowly when asked to', () => {
    const { clock, events, ask } = brainBench();
    ask('pensa devagar');
    clock.advance(1000 * 19);
    expect(events).toEqual([]);
    clock.advance(1000 * 2);
    expect(events[0]).toEqual({ kind: 'piece', turnId: 't', text: 'Pronto. Pensei devagar.' });
  });

  it('can be interrupted, and then says nothing more', () => {
    const { clock, brain, events, ask } = brainBench();
    ask('conta uma história');
    clock.advance(700);
    brain.interrupt('t');
    clock.advance(1000 * 10);
    expect(events).toHaveLength(1);
  });

  it('an interrupted turn that already ended changes nothing', () => {
    const { clock, brain, events, ask } = brainBench();
    ask('oi');
    clock.advance(1000);
    brain.interrupt('t');
    expect(events).toHaveLength(2);
  });

  it('a listener that left hears nothing', () => {
    const clock = manualClock();
    const brain = createScriptedBrain({ clock });
    const events: BrainEvent[] = [];
    const stop = brain.listen((event) => events.push(event));
    stop();
    brain.send({ turnId: 't', text: 'oi', name: 'Case', model: 'opus', persona: PERSONA });
    clock.advance(1000);
    expect(events).toEqual([]);
  });
});
