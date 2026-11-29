import type { RuntimeClock } from '@crowd-control/assistant-runtime';
import type { AssistantStatus } from '@crowd-control/protocol';
import type { PendingRequestPort } from './pending-request-port.ts';

export interface ScriptedPendingRequests extends PendingRequestPort {
  hold: (text: string) => void;
}

export function createScriptedPendingRequests(options: {
  clock: RuntimeClock;
  newId: () => string;
  delayMs: () => number;
  show: (pending: AssistantStatus['pendingRequest']) => void;
  send: (text: string) => void;
  drop: (text: string) => void;
}): ScriptedPendingRequests {
  let pending: NonNullable<AssistantStatus['pendingRequest']> | null = null;
  let cancelTimer: () => void = () => undefined;
  const clear = () => {
    cancelTimer();
    cancelTimer = () => undefined;
    pending = null;
    options.show(null);
  };
  const sendNow = () => {
    if (pending === null) return;
    const { text } = pending;
    clear();
    options.send(text);
  };
  return {
    hold: (text) => {
      const delayMs = options.delayMs();
      cancelTimer();
      if (delayMs === 0) {
        pending = null;
        options.show(null);
        options.send(text);
        return;
      }
      pending = {
        id: pending?.id ?? options.newId(),
        text,
        sendsAt: new Date(options.clock.now().getTime() + delayMs).toISOString(),
      };
      options.show(pending);
      cancelTimer = options.clock.after(delayMs, sendNow);
    },
    act: (action) => {
      if (pending === null) return 'none';
      if (action === 'send') {
        sendNow();
        return 'done';
      }
      const { text } = pending;
      clear();
      options.drop(text);
      return 'done';
    },
  };
}
