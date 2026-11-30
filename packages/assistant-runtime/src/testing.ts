import type { Brain, BrainEvent, BrainTurn, RuntimeClock } from './ports.ts';

export interface ManualClock extends RuntimeClock {
  advance: (milliseconds: number) => void;
  set: (when: Date) => void;
}

interface Pending {
  at: number;
  order: number;
  task: () => void;
}

export function manualClock(start = '2026-11-30T10:00:00'): ManualClock {
  let now = new Date(start).getTime();
  let order = 0;
  const pending = new Set<Pending>();
  return {
    now: () => new Date(now),
    after: (delayMs, task) => {
      order += 1;
      const entry = { at: now + delayMs, order, task };
      pending.add(entry);
      return () => {
        pending.delete(entry);
      };
    },
    advance: (milliseconds) => {
      const until = now + milliseconds;
      for (;;) {
        const next = [...pending]
          .filter((entry) => entry.at <= until)
          .sort((a, b) => a.at - b.at || a.order - b.order)[0];
        if (next === undefined) break;
        pending.delete(next);
        now = next.at;
        next.task();
      }
      now = until;
    },
    set: (when) => {
      now = when.getTime();
    },
  };
}

export function sequentialIds(prefix = 'id'): () => string {
  let count = 0;
  return () => {
    count += 1;
    return `${prefix}-${String(count)}`;
  };
}

export interface RecordingBrain {
  brain: Brain;
  sent: BrainTurn[];
  emit: (event: BrainEvent) => void;
}

export function recordingBrain(): RecordingBrain {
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
    emit: (event) => {
      for (const listener of [...listeners]) listener(event);
    },
  };
}
