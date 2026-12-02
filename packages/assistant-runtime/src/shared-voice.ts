import type { VoiceCommand, VoiceEvent, VoicePipeline } from './ports.ts';

type Listener = (event: VoiceEvent) => void;
type Speak = Extract<VoiceCommand, { kind: 'speak' }>;

const EVERY_LANE_EVENTS: ReadonlySet<VoiceEvent['kind']> = new Set([
  'microphone_health',
  'microphone_taken',
  'microphone_released',
  'capture_flowing',
]);
const EVERY_LANE_COMMANDS: ReadonlySet<VoiceCommand['kind']> = new Set(['volume']);

export interface SharedVoice {
  lane: (laneId: string) => VoicePipeline;
  giveMicrophoneTo: (laneId: string) => void;
  microphoneOwner: () => string;
}

interface WaitingSpeech {
  laneId: string;
  command: Speak;
}

interface Shared {
  pipeline: VoicePipeline;
  owner: string;
  lanes: Map<string, Set<Listener>>;
  speechOwners: Map<string, string>;
  floor: string | null;
  speaking: Set<string>;
  waiting: WaitingSpeech[];
  stopListening: (() => void) | null;
}

function deliver(shared: Shared, { laneId, event }: { laneId: string; event: VoiceEvent }): void {
  for (const listener of [...(shared.lanes.get(laneId) ?? [])]) listener(event);
}

function forwardSpeech(shared: Shared, { laneId, command }: WaitingSpeech): void {
  shared.floor = laneId;
  shared.speechOwners.set(command.speechId, laneId);
  shared.speaking.add(command.speechId);
  shared.pipeline.send(command);
}

function passTheFloor(shared: Shared): void {
  shared.floor = null;
  const next = shared.waiting[0];
  if (next === undefined) return;
  const theirs = shared.waiting.filter((each) => each.laneId === next.laneId);
  shared.waiting = shared.waiting.filter((each) => each.laneId !== next.laneId);
  for (const speech of theirs) forwardSpeech(shared, speech);
}

function onPipelineEvent(shared: Shared, event: VoiceEvent): void {
  if (event.kind === 'spoken') {
    const laneId = shared.speechOwners.get(event.speechId);
    shared.speechOwners.delete(event.speechId);
    shared.speaking.delete(event.speechId);
    if (laneId !== undefined) deliver(shared, { laneId, event });
    if (shared.speaking.size === 0) passTheFloor(shared);
    return;
  }
  if (EVERY_LANE_EVENTS.has(event.kind)) {
    for (const laneId of [...shared.lanes.keys()]) deliver(shared, { laneId, event });
    return;
  }
  deliver(shared, { laneId: shared.owner, event });
}

function stopSpeakingOf(shared: Shared, laneId: string): void {
  const dropped = shared.waiting.filter((each) => each.laneId === laneId);
  shared.waiting = shared.waiting.filter((each) => each.laneId !== laneId);
  if (shared.floor === laneId || shared.floor === null) {
    shared.pipeline.send({ kind: 'stop_speaking' });
  }
  if (dropped.length === 0) return;
  queueMicrotask(() => {
    for (const { command } of dropped) {
      deliver(shared, {
        laneId,
        event: { kind: 'spoken', speechId: command.speechId, completed: false },
      });
    }
  });
}

function sendFrom(shared: Shared, { laneId, command }: { laneId: string; command: VoiceCommand }) {
  if (command.kind === 'speak') {
    if (shared.floor === null || shared.floor === laneId)
      forwardSpeech(shared, { laneId, command });
    else shared.waiting.push({ laneId, command });
    return;
  }
  if (command.kind === 'stop_speaking') {
    stopSpeakingOf(shared, laneId);
    return;
  }
  if (EVERY_LANE_COMMANDS.has(command.kind) || laneId === shared.owner) {
    shared.pipeline.send(command);
  }
}

function listenOn(shared: Shared, { laneId, listener }: { laneId: string; listener: Listener }) {
  const listeners = shared.lanes.get(laneId) ?? new Set<Listener>();
  listeners.add(listener);
  shared.lanes.set(laneId, listeners);
  shared.stopListening ??= shared.pipeline.listen((event) => {
    onPipelineEvent(shared, event);
  });
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) shared.lanes.delete(laneId);
    if (shared.lanes.size > 0) return;
    shared.stopListening?.();
    shared.stopListening = null;
  };
}

export function createSharedVoice(
  pipeline: VoicePipeline,
  { firstOwner }: { firstOwner: string },
): SharedVoice {
  const shared: Shared = {
    pipeline,
    owner: firstOwner,
    lanes: new Map(),
    speechOwners: new Map(),
    floor: null,
    speaking: new Set(),
    waiting: [],
    stopListening: null,
  };
  return {
    lane: (laneId) => ({
      listen: (listener) => listenOn(shared, { laneId, listener }),
      send: (command) => {
        sendFrom(shared, { laneId, command });
      },
      ...(pipeline.captureFlowing === undefined ? {} : { captureFlowing: pipeline.captureFlowing }),
    }),
    giveMicrophoneTo: (laneId) => {
      shared.owner = laneId;
    },
    microphoneOwner: () => shared.owner,
  };
}
