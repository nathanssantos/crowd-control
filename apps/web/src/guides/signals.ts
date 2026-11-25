import type { GuidePreparation, GuideSignal } from './types.ts';

type Listener<Message> = (message: Message) => void;

function channel<Message>() {
  const listeners = new Set<Listener<Message>>();
  return {
    send: (message: Message) => {
      for (const listener of [...listeners]) listener(message);
    },
    listen: (listener: Listener<Message>) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

const signals = channel<GuideSignal>();
const preparations = channel<GuidePreparation>();

export const signalGuide = signals.send;
export const onGuideSignal = signals.listen;
export const prepareForGuide = preparations.send;
export const onGuidePreparation = preparations.listen;
