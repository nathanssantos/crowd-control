import {
  type AssistantCaption,
  type AssistantSettings,
  type AssistantStatus,
  DEFAULT_ASSISTANT_SETTINGS,
} from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import type { Brain, BrainEvent, BrainTurn, VoiceCommand } from './ports.ts';
import { createAssistantRuntime } from './runtime.ts';
import { createScriptedVoice } from './scripted.ts';
import { createSharedVoice } from './shared-voice.ts';
import { manualClock, sequentialIds } from './testing.ts';

const SHOP = 'shop';
const DOCS = 'docs';
const THINKING = 600;
const SAYING = 900;
const LONG_ANSWER = 'Esta é uma resposta longa o bastante para ainda estar sendo falada.';

function manualBrain() {
  const listeners = new Set<(event: BrainEvent) => void>();
  const sent: BrainTurn[] = [];
  const brain: Brain = {
    listen: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    send: (turn) => sent.push(turn),
    interrupt: () => undefined,
  };
  return {
    brain,
    sent,
    emit: (event: BrainEvent) => {
      for (const listener of [...listeners]) listener(event);
    },
  };
}

function twoWindows() {
  const clock = manualClock();
  const voice = createScriptedVoice({ clock, newId: sequentialIds('heard') });
  const shared = createSharedVoice(voice, { firstOwner: SHOP });
  const newId = sequentialIds('id');
  const face = (laneId: string, settings: AssistantSettings) => {
    const brain = manualBrain();
    const statuses: AssistantStatus[] = [];
    const captions = new Map<string, AssistantCaption>();
    const runtime = createAssistantRuntime({
      voice: shared.lane(laneId),
      brain: brain.brain,
      settings: () => settings,
      persona: () => ({ prompt: '', honesty: 90, humor: 75 }),
      clock,
      newId,
      onStatus: (status) => statuses.push(status),
      onCaption: (caption) => captions.set(caption.id, caption),
      onLevels: () => undefined,
      changeSettings: () => undefined,
      onDictation: () => undefined,
      ownsMicrophone: shared.microphoneOwner() === laneId,
    });
    runtime.start();
    return {
      runtime,
      brain,
      statuses,
      state: () => runtime.status().state,
      states: () => statuses.map((status) => status.state),
      captions: () => [...captions.values()],
    };
  };
  const shop = face(SHOP, { ...DEFAULT_ASSISTANT_SETTINGS, voice: 'pm_alex' });
  const docs = face(DOCS, { ...DEFAULT_ASSISTANT_SETTINGS, voice: 'pf_dora' });
  const bringToFront = (from: typeof shop, to: typeof shop, laneId: string) => {
    const handOver = from.runtime.yieldMicrophone();
    shared.giveMicrophoneTo(laneId);
    to.runtime.takeMicrophone(handOver);
  };
  const speeches = () =>
    voice.commands().filter((command): command is Extract<VoiceCommand, { kind: 'speak' }> => {
      return command.kind === 'speak';
    });
  return { clock, voice, shop, docs, bringToFront, speeches };
}

function typedTurn(face: ReturnType<typeof twoWindows>['shop'], turnId: string) {
  face.brain.emit({ kind: 'started', turnId, text: 'faz o deploy', source: 'typed' });
}

describe('the faces of two windows share one voice', () => {
  it('a turn typed in the window behind shows only on its own face', () => {
    const rig = twoWindows();
    typedTurn(rig.docs, 'docs-1');
    expect(rig.docs.state()).toBe('thinking');
    expect(rig.docs.captions().map((caption) => caption.text)).toEqual(['faz o deploy']);
    expect(rig.shop.state()).toBe('idle');
    expect(rig.shop.captions()).toEqual([]);
  });

  it('only the face in front opens the microphone and hears the person', () => {
    const rig = twoWindows();
    expect(rig.docs.runtime.talk('tap')).toBe('unavailable');
    expect(rig.shop.runtime.talk('tap')).toBe('accepted');
    expect(rig.shop.runtime.status().microphoneOpen).toBe(true);
    expect(rig.docs.runtime.status().microphoneOpen).toBe(false);
    rig.voice.simulate({ kind: 'say', text: 'oi', durationMs: SAYING });
    rig.clock.advance(SAYING);
    expect(rig.shop.brain.sent.map((turn) => turn.text)).toEqual(['oi']);
    expect(rig.docs.brain.sent).toEqual([]);
    expect(rig.docs.states()).not.toContain('listening');
  });

  it('an answer of the window behind is spoken in its voice after the speech in progress, without moving the face in front', () => {
    const rig = twoWindows();
    rig.shop.runtime.announce(LONG_ANSWER);
    typedTurn(rig.docs, 'docs-1');
    rig.docs.brain.emit({ kind: 'piece', turnId: 'docs-1', text: 'Deploy feito.' });
    rig.docs.brain.emit({ kind: 'done', turnId: 'docs-1', waitsForYou: false });
    expect(rig.speeches().map((speech) => speech.voice)).toEqual(['pm_alex']);
    rig.clock.advance(1000 * 10);
    expect(rig.speeches().map((speech) => [speech.text, speech.voice])).toEqual([
      [LONG_ANSWER, 'pm_alex'],
      ['Deploy feito.', 'pf_dora'],
    ]);
    expect(rig.shop.captions()).toEqual([]);
    expect(rig.docs.captions().map((caption) => caption.text)).toEqual([
      'faz o deploy',
      'Deploy feito.',
    ]);
    expect(rig.shop.state()).toBe('idle');
  });

  it('a turn keeps running on its own face when the window loses focus, and the face in front shows its own state', () => {
    const rig = twoWindows();
    rig.shop.runtime.talk('tap');
    rig.voice.simulate({ kind: 'say', text: 'qual o status', durationMs: SAYING });
    rig.clock.advance(SAYING);
    const asked = rig.shop.brain.sent[0]?.turnId ?? '';
    expect(rig.shop.state()).toBe('thinking');
    rig.bringToFront(rig.shop, rig.docs, DOCS);
    expect(rig.shop.state()).toBe('thinking');
    expect(rig.shop.runtime.status()).toMatchObject({
      microphoneOpen: false,
      conversation: 'asleep',
    });
    expect(rig.docs.state()).toBe('idle');
    expect(rig.docs.runtime.status()).toMatchObject({ microphoneOpen: true, conversation: 'open' });
    rig.shop.brain.emit({ kind: 'piece', turnId: asked, text: 'Tudo verde.' });
    rig.shop.brain.emit({ kind: 'done', turnId: asked, waitsForYou: false });
    rig.clock.advance(THINKING);
    expect(rig.speeches().at(-1)).toMatchObject({ text: 'Tudo verde.', voice: 'pm_alex' });
    expect(rig.docs.captions()).toEqual([]);
    expect(rig.docs.states()).not.toContain('speaking');
  });

  it('stopping the speech on one face never cuts the other', () => {
    const rig = twoWindows();
    rig.shop.runtime.announce(LONG_ANSWER);
    typedTurn(rig.docs, 'docs-1');
    rig.docs.brain.emit({ kind: 'piece', turnId: 'docs-1', text: 'Deploy feito.' });
    expect(rig.docs.state()).toBe('speaking');
    rig.docs.runtime.stopSpeaking();
    rig.clock.advance(1000 * 10);
    expect(rig.voice.commands().some((command) => command.kind === 'stop_speaking')).toBe(false);
    expect(rig.speeches().map((speech) => speech.text)).toEqual([LONG_ANSWER]);
    expect(rig.docs.captions().at(-1)).toMatchObject({ text: 'Deploy feito.', cut: true });
  });
});
