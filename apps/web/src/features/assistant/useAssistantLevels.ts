import type { LevelsFrame } from '@crowd-control/protocol';
import { type RefObject, useEffect, useRef } from 'react';
import type { EventStream } from '../../api/client.ts';
import { useApiClient } from '../../panelContext.ts';

const REOPEN_AFTER_MS = 2000;

export function useAssistantLevels(): RefObject<LevelsFrame | null> {
  const client = useApiClient();
  const latest = useRef<LevelsFrame | null>(null);

  useEffect(() => {
    let stopped = false;
    let stream: EventStream | null = null;
    let reopen: ReturnType<typeof setTimeout> | null = null;
    const open = () => {
      stream = client.openAssistantLevels({
        onLevels: (frame) => {
          latest.current = frame;
        },
        onClose: () => {
          latest.current = null;
          if (!stopped) reopen = setTimeout(open, REOPEN_AFTER_MS);
        },
      });
    };
    open();
    return () => {
      stopped = true;
      if (reopen !== null) clearTimeout(reopen);
      stream?.close();
    };
  }, [client]);

  return latest;
}
