import type { HeavyWork } from '@crowd-control/protocol';

export interface HeavyWorkEvents {
  onQueued: (work: HeavyWork) => void;
  onStarted: (work: HeavyWork) => void;
  onFinished: (work: HeavyWork) => void;
}

export interface HeavyWorkGate {
  enter: (work: HeavyWork, signal: AbortSignal) => Promise<void>;
  leave: (toolUseId: string) => HeavyWork | null;
  leaveAllOf: (sessionId: string) => void;
  heldBy: (sessionId: string) => HeavyWork[];
  holds: (toolUseId: string) => boolean;
}

interface InLine {
  work: HeavyWork;
  letIn: () => void;
}

function collides(a: HeavyWork, b: HeavyWork): boolean {
  return a.resources.some((resource) => b.resources.includes(resource));
}

export function createHeavyWorkGate(events: HeavyWorkEvents): HeavyWorkGate {
  const running = new Map<string, HeavyWork>();
  let line: InLine[] = [];

  function start(work: HeavyWork): void {
    running.set(work.toolUseId, work);
    events.onStarted(work);
  }

  function isFree(work: HeavyWork, ahead: readonly InLine[]): boolean {
    return (
      ![...running.values()].some((other) => collides(work, other)) &&
      !ahead.some((other) => collides(work, other.work))
    );
  }

  function advance(): void {
    const stillWaiting: InLine[] = [];
    const letIn: InLine[] = [];
    for (const entry of line) {
      if (isFree(entry.work, stillWaiting)) {
        running.set(entry.work.toolUseId, entry.work);
        letIn.push(entry);
      } else {
        stillWaiting.push(entry);
      }
    }
    line = stillWaiting;
    for (const entry of letIn) {
      events.onStarted(entry.work);
      entry.letIn();
    }
  }

  function leaveLine(toolUseId: string): void {
    const entry = line.find((candidate) => candidate.work.toolUseId === toolUseId);
    if (!entry) return;
    line = line.filter((candidate) => candidate !== entry);
    events.onFinished(entry.work);
    entry.letIn();
    advance();
  }

  function leave(toolUseId: string): HeavyWork | null {
    const work = running.get(toolUseId);
    if (!work) return null;
    running.delete(toolUseId);
    events.onFinished(work);
    advance();
    return work;
  }

  return {
    enter(work, signal) {
      if (signal.aborted || running.has(work.toolUseId)) return Promise.resolve();
      if (isFree(work, line)) {
        start(work);
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        const giveUp = () => {
          leaveLine(work.toolUseId);
        };
        signal.addEventListener('abort', giveUp, { once: true });
        line.push({
          work,
          letIn: () => {
            signal.removeEventListener('abort', giveUp);
            resolve();
          },
        });
        events.onQueued(work);
      });
    },

    leave,

    leaveAllOf(sessionId) {
      for (const { work } of line.filter((entry) => entry.work.sessionId === sessionId)) {
        leaveLine(work.toolUseId);
      }
      for (const work of [...running.values()]) {
        if (work.sessionId === sessionId) leave(work.toolUseId);
      }
    },

    heldBy: (sessionId) => [...running.values()].filter((work) => work.sessionId === sessionId),

    holds: (toolUseId) => running.has(toolUseId),
  };
}
