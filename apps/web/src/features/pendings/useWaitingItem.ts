import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';
import { useApiClient } from '../../panelContext.ts';

export interface WaitingItemChange {
  start: () => void;
  changing: boolean;
  failed: boolean;
}

export function useWaitingItem(
  to: 'dismiss' | 'restore',
  key: string,
  onChanged: () => void,
): WaitingItemChange {
  const client = useApiClient();
  const changeInFlight = useRef(false);
  const change = useMutation({
    mutationFn: () => (to === 'dismiss' ? client.dismissWaiting(key) : client.restoreWaiting(key)),
    onSuccess: onChanged,
    onSettled: () => {
      changeInFlight.current = false;
    },
  });
  return {
    start: () => {
      if (changeInFlight.current) return;
      changeInFlight.current = true;
      change.mutate();
    },
    changing: change.isPending,
    failed: change.isError,
  };
}
