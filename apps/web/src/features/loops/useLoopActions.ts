import type { LoopClosing, LoopItemState, LoopLedger } from '@crowd-control/protocol';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { useApiClient } from '../../panelContext.ts';
import { loopQueryKey, loopsQueryKey } from './loopStatus.ts';

type LoopChange =
  | { kind: 'item'; itemNumber: string; state: LoopItemState }
  | { kind: 'status'; status: LoopClosing };

export interface LoopActions {
  markItem: (itemNumber: string, state: LoopItemState) => void;
  setStatus: (status: LoopClosing, onChanged?: () => void) => void;
  changing: LoopChange | null;
  failed: boolean;
  error: unknown;
}

export function useLoopActions(projectId: string, scope: string): LoopActions {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const changeInFlight = useRef(false);
  const change = useMutation({
    mutationFn: (wanted: LoopChange): Promise<LoopLedger> =>
      wanted.kind === 'item'
        ? client.markLoopItem(projectId, scope, wanted.itemNumber, wanted.state)
        : client.setLoopStatus(projectId, scope, wanted.status),
    onSuccess: (ledger) => {
      queryClient.setQueryData(loopQueryKey(projectId, scope), ledger);
      void queryClient.invalidateQueries({ queryKey: loopsQueryKey(projectId) });
    },
    onSettled: () => {
      changeInFlight.current = false;
    },
  });

  const start = (wanted: LoopChange, onChanged?: () => void) => {
    if (changeInFlight.current) return;
    changeInFlight.current = true;
    change.mutate(wanted, onChanged === undefined ? {} : { onSuccess: onChanged });
  };

  return {
    markItem: (itemNumber, state) => {
      start({ kind: 'item', itemNumber, state });
    },
    setStatus: (status, onChanged) => {
      start({ kind: 'status', status }, onChanged);
    },
    changing: change.isPending ? change.variables : null,
    failed: change.isError,
    error: change.error,
  };
}
