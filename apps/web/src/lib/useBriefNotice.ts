import { useCallback, useEffect, useRef, useState } from 'react';

const NOTICE_MS = 1000 * 6; // 6 s

export interface BriefNotice {
  shown: boolean;
  show: () => void;
}

export function useBriefNotice(durationMs: number = NOTICE_MS): BriefNotice {
  const [shown, setShown] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  const show = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    setShown(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setShown(false);
    }, durationMs);
  }, [durationMs]);

  return { shown, show };
}
