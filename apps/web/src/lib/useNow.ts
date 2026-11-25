import { useEffect, useState } from 'react';

const TICK_MS = 1000;

export function useCurrentTime(): number {
  const [mountedAt] = useState(() => Date.now());
  return useNow() ?? mountedAt;
}

export function useNow(): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => {
      setNow(Date.now());
    };
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, TICK_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);
  return now;
}
