import { useRef, useState } from 'react';

export interface OnceAtATime {
  busy: boolean;
  failure: unknown;
  run: (action: () => Promise<void>) => void;
}

const NO_FAILURE = null;

export function useOnceAtATime(): OnceAtATime {
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(NO_FAILURE);

  const run = (action: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFailure(NO_FAILURE);
    action()
      .catch((error: unknown) => {
        setFailure(error);
      })
      .finally(() => {
        inFlight.current = false;
        setBusy(false);
      });
  };

  return { busy, failure, run };
}
