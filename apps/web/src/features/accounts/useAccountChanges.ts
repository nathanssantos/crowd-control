import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';

interface AccountChangeRequest {
  key: string;
  accountId: string | null;
  run: () => Promise<unknown>;
}

export interface AccountChanges {
  start: (request: AccountChangeRequest, onDone?: () => void) => void;
  busyKey: string | null;
  failedAccountId: string | null | undefined;
  error: unknown;
}

export function useAccountChanges(): AccountChanges {
  const changeInFlight = useRef(false);
  const change = useMutation({
    mutationFn: (request: AccountChangeRequest) => request.run(),
    onSettled: () => {
      changeInFlight.current = false;
    },
  });
  return {
    start: (request, onDone) => {
      if (changeInFlight.current) return;
      changeInFlight.current = true;
      change.mutate(request, onDone === undefined ? {} : { onSuccess: onDone });
    },
    busyKey: change.isPending ? change.variables.key : null,
    failedAccountId: change.isError ? change.variables.accountId : undefined,
    error: change.error,
  };
}
