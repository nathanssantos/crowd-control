import { useEffect, useRef, useState } from 'react';
import { useApiClient, usePanelStore } from '../../panelContext.ts';

export function useStalePanel(): boolean {
  const client = useApiClient();
  const online = usePanelStore((state) => state.connection === 'online');
  const [firstBuild, setFirstBuild] = useState<string | null>(null);
  const [servedBuild, setServedBuild] = useState<string | null>(null);
  const lastQuestion = useRef(0);

  useEffect(() => {
    let unmounted = false;
    const ask = () => {
      lastQuestion.current += 1;
      const question = lastQuestion.current;
      client
        .info()
        .then((info) => {
          const build = info.webBuildId ?? null;
          if (unmounted || question !== lastQuestion.current || build === null) return;
          setFirstBuild((known) => known ?? build);
          setServedBuild(build);
        })
        .catch(() => undefined);
    };
    if (online) ask();
    window.addEventListener('focus', ask);
    return () => {
      unmounted = true;
      window.removeEventListener('focus', ask);
    };
  }, [client, online]);

  return firstBuild !== null && servedBuild !== null && firstBuild !== servedBuild;
}
