import { describe, expect, it } from 'vitest';
import { createBrainRouting } from './brain-routing.ts';
import type { Brain, BrainEvent, BrainTurn } from './ports.ts';

function sharedBrain() {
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
    listening: () => listeners.size,
    emit: (event: BrainEvent) => {
      for (const listener of [...listeners]) listener(event);
    },
  };
}

function turn(turnId: string): BrainTurn {
  return {
    turnId,
    text: 'oi',
    name: 'Case',
    model: 'sonnet',
    persona: { prompt: '', honesty: 90, humor: 75 },
  };
}

function face(front: boolean) {
  const heard: BrainEvent[] = [];
  return { front: () => front, heard };
}

describe('one brain shared by the faces of several windows', () => {
  it('a turn sent by a face comes back only to that face, even when another is in front', () => {
    const shared = sharedBrain();
    const routing = createBrainRouting(shared.brain);
    const shop = face(false);
    const docs = face(true);
    const shopBrain = routing.brainFor(shop);
    shopBrain.listen((event) => shop.heard.push(event));
    routing.brainFor(docs).listen((event) => docs.heard.push(event));
    shopBrain.send(turn('t1'));
    shared.emit({ kind: 'piece', turnId: 't1', text: 'resposta' });
    shared.emit({ kind: 'done', turnId: 't1', waitsForYou: false });
    expect(shop.heard.map((event) => event.kind)).toEqual(['piece', 'done']);
    expect(docs.heard).toEqual([]);
    expect(shared.listening()).toBe(1);
  });

  it('a turn nobody sent, like a notice, goes to the face in front and stays there to its end', () => {
    const shared = sharedBrain();
    const routing = createBrainRouting(shared.brain);
    let docsInFront = true;
    const shop = { front: () => !docsInFront, heard: [] as BrainEvent[] };
    const docs = { front: () => docsInFront, heard: [] as BrainEvent[] };
    routing.brainFor(shop).listen((event) => shop.heard.push(event));
    routing.brainFor(docs).listen((event) => docs.heard.push(event));
    shared.emit({ kind: 'piece', turnId: 'notice-1', text: 'Aviso' });
    docsInFront = false;
    shared.emit({ kind: 'done', turnId: 'notice-1', waitsForYou: false });
    expect(docs.heard.map((event) => event.kind)).toEqual(['piece', 'done']);
    expect(shop.heard).toEqual([]);
  });
});
