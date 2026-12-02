import type { Brain, BrainEvent } from './ports.ts';

type Listener = (event: BrainEvent) => void;

export interface RoutedFace {
  front: () => boolean;
}

export interface BrainRouting {
  brainFor: (face: RoutedFace) => Brain;
}

interface Routing {
  brain: Brain;
  faces: Map<RoutedFace, Set<Listener>>;
  owners: Map<string, RoutedFace>;
  stopListening: (() => void) | null;
}

function ownerOf(routing: Routing, turnId: string): RoutedFace | undefined {
  const known = routing.owners.get(turnId);
  if (known !== undefined && routing.faces.has(known)) return known;
  const faces = [...routing.faces.keys()];
  const chosen = faces.find((face) => face.front()) ?? faces[0];
  if (chosen !== undefined) routing.owners.set(turnId, chosen);
  return chosen;
}

function route(routing: Routing, event: BrainEvent): void {
  const owner = ownerOf(routing, event.turnId);
  if (event.kind === 'done' || event.kind === 'failed') routing.owners.delete(event.turnId);
  if (owner === undefined) return;
  for (const listener of [...(routing.faces.get(owner) ?? [])]) listener(event);
}

function listenFor(routing: Routing, { face, listener }: { face: RoutedFace; listener: Listener }) {
  const listeners = routing.faces.get(face) ?? new Set<Listener>();
  listeners.add(listener);
  routing.faces.set(face, listeners);
  routing.stopListening ??= routing.brain.listen((event) => {
    route(routing, event);
  });
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) routing.faces.delete(face);
    if (routing.faces.size > 0) return;
    routing.stopListening?.();
    routing.stopListening = null;
  };
}

function placingThrough(brain: Brain): Pick<Brain, 'canPlace' | 'place'> {
  const { canPlace, place } = brain;
  if (canPlace === undefined || place === undefined) return {};
  return { canPlace, place };
}

export function createBrainRouting(brain: Brain): BrainRouting {
  const routing: Routing = { brain, faces: new Map(), owners: new Map(), stopListening: null };
  return {
    brainFor: (face) => ({
      listen: (listener) => listenFor(routing, { face, listener }),
      send: (turn) => {
        routing.owners.set(turn.turnId, face);
        brain.send(turn);
      },
      interrupt: (turnId) => {
        brain.interrupt(turnId);
      },
      ...placingThrough(brain),
    }),
  };
}
