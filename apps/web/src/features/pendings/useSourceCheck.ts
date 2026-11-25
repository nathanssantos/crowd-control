import { useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useApiClient } from '../../panelContext.ts';

export interface SourceCheck {
  check: (projectIds: string[]) => void;
  checking: boolean;
  startedAt: number | null;
  failed: boolean;
  error: unknown;
}

export function useSourceCheck(): SourceCheck {
  const client = useApiClient();
  const checkInFlight = useRef(false);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const reading = useMutation({
    mutationFn: (projectIds: string[]) =>
      Promise.all(projectIds.map((projectId) => client.checkPendings(projectId))),
    onSettled: () => {
      checkInFlight.current = false;
    },
  });
  return {
    check: (projectIds) => {
      if (checkInFlight.current || projectIds.length === 0) return;
      checkInFlight.current = true;
      setStartedAt(Date.now());
      reading.mutate(projectIds);
    },
    checking: reading.isPending,
    startedAt: reading.isPending ? startedAt : null,
    failed: reading.isError,
    error: reading.error,
  };
}
