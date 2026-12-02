import { describe, expect, it } from 'vitest';
import type { VoiceCommand, VoiceEvent, VoicePipeline } from './ports.ts';
import { createSharedVoice } from './shared-voice.ts';

const SHOP = 'shop';
const DOCS = 'docs';

function recordingPipeline() {
  const listeners = new Set<(event: VoiceEvent) => void>();
  const sent: VoiceCommand[] = [];
  const pipeline: VoicePipeline = {
    listen: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    send: (command) => sent.push(command),
  };
  return {
    pipeline,
    sent,
    listening: () => listeners.size,
    emit: (event: VoiceEvent) => {
      for (const listener of [...listeners]) listener(event);
    },
    spokenIds: () =>
      sent.flatMap((command) => (command.kind === 'speak' ? [command.speechId] : [])),
  };
}

function laneEvents(lane: VoicePipeline): VoiceEvent[] {
  const events: VoiceEvent[] = [];
  lane.listen((event) => events.push(event));
  return events;
}

function speak(speechId: string, voice: string): VoiceCommand {
  return { kind: 'speak', speechId, text: `fala ${speechId}`, voice };
}

describe('one voice shared by the faces of several windows', () => {
  it('only the lane that owns the microphone hears the person and drives the microphone', () => {
    const rig = recordingPipeline();
    const shared = createSharedVoice(rig.pipeline, { firstOwner: SHOP });
    const shop = shared.lane(SHOP);
    const docs = shared.lane(DOCS);
    const heardInShop = laneEvents(shop);
    const heardInDocs = laneEvents(docs);
    docs.send({ kind: 'open_microphone', glossary: [] });
    shop.send({ kind: 'close_microphone' });
    rig.emit({ kind: 'speech_started', at: 'now', overlapsAssistant: false });
    expect(rig.sent).toEqual([{ kind: 'close_microphone' }]);
    expect(heardInShop.map((event) => event.kind)).toEqual(['speech_started']);
    expect(heardInDocs).toEqual([]);
    shared.giveMicrophoneTo(DOCS);
    rig.emit({ kind: 'speech_ended', at: 'later' });
    docs.send({ kind: 'open_microphone', glossary: [] });
    expect(heardInDocs.map((event) => event.kind)).toEqual(['speech_ended']);
    expect(rig.sent.at(-1)).toEqual({ kind: 'open_microphone', glossary: [] });
  });

  it('a problem of the microphone reaches every lane, since the microphone is one', () => {
    const rig = recordingPipeline();
    const shared = createSharedVoice(rig.pipeline, { firstOwner: SHOP });
    const heardInDocs = laneEvents(shared.lane(DOCS));
    laneEvents(shared.lane(SHOP));
    rig.emit({ kind: 'microphone_health', delivering: false, problem: 'silent' });
    expect(heardInDocs.map((event) => event.kind)).toEqual(['microphone_health']);
  });

  it('every lane hears when the capture starts and stops delivering audio, and can ask whether it flows', () => {
    const { pipeline, emit } = recordingPipeline();
    const capture = { flowing: false };
    pipeline.captureFlowing = () => capture.flowing;
    const voice = createSharedVoice(pipeline, { firstOwner: SHOP });
    const shop = laneEvents(voice.lane(SHOP));
    const docsLane = voice.lane(DOCS);
    const docs = laneEvents(docsLane);
    capture.flowing = true;
    emit({ kind: 'capture_flowing', flowing: true });
    expect(shop).toEqual([{ kind: 'capture_flowing', flowing: true }]);
    expect(docs).toEqual([{ kind: 'capture_flowing', flowing: true }]);
    expect(docsLane.captureFlowing?.()).toBe(true);
  });

  it('a lane of a pipeline that does not report its capture does not claim to', () => {
    const { pipeline } = recordingPipeline();
    const voice = createSharedVoice(pipeline, { firstOwner: SHOP });
    expect(voice.lane(SHOP).captureFlowing).toBeUndefined();
  });

  it('a speech of another lane waits until the speech in progress ends, and keeps its voice', () => {
    const rig = recordingPipeline();
    const shared = createSharedVoice(rig.pipeline, { firstOwner: SHOP });
    const shop = shared.lane(SHOP);
    const docs = shared.lane(DOCS);
    const heardInShop = laneEvents(shop);
    const heardInDocs = laneEvents(docs);
    shop.send(speak('s1', 'pm_alex'));
    docs.send(speak('d1', 'pf_dora'));
    shop.send(speak('s2', 'pm_alex'));
    expect(rig.spokenIds()).toEqual(['s1', 's2']);
    rig.emit({ kind: 'spoken', speechId: 's1', completed: true });
    expect(rig.spokenIds()).toEqual(['s1', 's2']);
    rig.emit({ kind: 'spoken', speechId: 's2', completed: true });
    expect(rig.spokenIds()).toEqual(['s1', 's2', 'd1']);
    expect(rig.sent.at(-1)).toMatchObject({ speechId: 'd1', voice: 'pf_dora' });
    rig.emit({ kind: 'spoken', speechId: 'd1', completed: true });
    expect(heardInShop.map((event) => event.kind === 'spoken' && event.speechId)).toEqual([
      's1',
      's2',
    ]);
    expect(heardInDocs.map((event) => event.kind === 'spoken' && event.speechId)).toEqual(['d1']);
  });

  it('stopping a lane that waits drops only its speeches, and never cuts the lane that speaks', async () => {
    const rig = recordingPipeline();
    const shared = createSharedVoice(rig.pipeline, { firstOwner: SHOP });
    const shop = shared.lane(SHOP);
    const docs = shared.lane(DOCS);
    laneEvents(shop);
    const heardInDocs = laneEvents(docs);
    shop.send(speak('s1', 'pm_alex'));
    docs.send(speak('d1', 'pf_dora'));
    docs.send({ kind: 'stop_speaking' });
    await Promise.resolve();
    expect(rig.sent.some((command) => command.kind === 'stop_speaking')).toBe(false);
    expect(heardInDocs).toEqual([{ kind: 'spoken', speechId: 'd1', completed: false }]);
    rig.emit({ kind: 'spoken', speechId: 's1', completed: true });
    expect(rig.spokenIds()).toEqual(['s1']);
  });

  it('stopping the lane that speaks stops the pipeline, and the next lane speaks after', () => {
    const rig = recordingPipeline();
    const shared = createSharedVoice(rig.pipeline, { firstOwner: SHOP });
    const shop = shared.lane(SHOP);
    const docs = shared.lane(DOCS);
    laneEvents(shop);
    laneEvents(docs);
    shop.send(speak('s1', 'pm_alex'));
    docs.send(speak('d1', 'pf_dora'));
    shop.send({ kind: 'stop_speaking' });
    expect(rig.sent.at(-1)).toEqual({ kind: 'stop_speaking' });
    rig.emit({ kind: 'spoken', speechId: 's1', completed: false });
    expect(rig.spokenIds()).toEqual(['s1', 'd1']);
  });

  it('listens to the pipeline once, and leaves it when the last lane leaves', () => {
    const rig = recordingPipeline();
    const shared = createSharedVoice(rig.pipeline, { firstOwner: SHOP });
    const leaveShop = shared.lane(SHOP).listen(() => undefined);
    const leaveDocs = shared.lane(DOCS).listen(() => undefined);
    expect(rig.listening()).toBe(1);
    leaveShop();
    expect(rig.listening()).toBe(1);
    leaveDocs();
    expect(rig.listening()).toBe(0);
  });
});
