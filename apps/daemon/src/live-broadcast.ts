import { type LiveFrame, liveTextKey } from '@crowd-control/protocol';

const LIVE_FLUSH_INTERVAL_MS = 60;

export type LiveListener = (frame: LiveFrame) => void;

export interface LiveBroadcast {
  publish: (frame: LiveFrame) => void;
  subscribe: (listener: LiveListener) => () => void;
  flush: () => void;
}

export function createLiveBroadcast(
  schedule: (flush: () => void) => void = (flush) => {
    setTimeout(flush, LIVE_FLUSH_INTERVAL_MS).unref();
  },
): LiveBroadcast {
  const listeners = new Set<LiveListener>();
  const waiting = new Map<string, LiveFrame>();
  let scheduled = false;

  function flush(): void {
    scheduled = false;
    const batch = [...waiting.values()];
    waiting.clear();
    for (const frame of batch) {
      for (const listener of listeners) listener(frame);
    }
  }

  return {
    flush,
    publish(frame) {
      if (listeners.size === 0) return;
      const key = keyOf(frame);
      const earlier = waiting.get(key);
      waiting.set(key, merged(earlier, frame));
      if (scheduled) return;
      scheduled = true;
      schedule(flush);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

function keyOf(frame: LiveFrame): string {
  if (frame.live === 'text') return `text:${liveTextKey(frame)}`;
  return `activity:${frame.sessionId}:${frame.agentToolUseId ?? ''}:${frame.activity.kind}`;
}

function merged(earlier: LiveFrame | undefined, frame: LiveFrame): LiveFrame {
  if (frame.live === 'text' && earlier?.live === 'text') {
    return { ...earlier, text: earlier.text + frame.text };
  }
  return frame;
}
