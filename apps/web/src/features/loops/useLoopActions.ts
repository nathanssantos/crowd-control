import type { LoopClosing, LoopItemState, LoopLedger } from '@crowd-control/protocol';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import type { ApiClient, LoopReference } from '../../api/client.ts';
import { useApiClient } from '../../panelContext.ts';
import { loopQueryKey, loopsQueryKey } from './loopStatus.ts';

type LoopChange =
  | { kind: 'item'; itemNumber: string; state: LoopItemState }
  | { kind: 'status'; status: LoopClosing }
  | { kind: 'pause'; question: string }
  | { kind: 'resume' }
  | { kind: 'mode'; mode: string };

export interface LoopActions {
  markItem: (itemNumber: string, state: LoopItemState) => void;
  setStatus: (status: LoopClosing, onChanged?: () => void) => void;
  pause: (question: string, onChanged: () => void) => void;
  resume: (onChanged: () => void) => void;
  setMode: (mode: string) => void;
  changing: LoopChange | null;
  failed: boolean;
  error: unknown;
}

interface LoopChangeRequest {
  client: ApiClient;
  loop: LoopReference;
  wanted: LoopChange;
}

function sendLoopChange({ client, loop, wanted }: LoopChangeRequest): Promise<LoopLedger> {
  switch (wanted.kind) {
    case 'item':
      return client.markLoopItem({ ...loop, itemNumber: wanted.itemNumber, state: wanted.state });
    case 'status':
      return client.setLoopStatus({ ...loop, status: wanted.status });
    case 'pause':
      return client.pauseLoop({ ...loop, question: wanted.question });
    case 'resume':
      return client.resumeLoop(loop.projectId, loop.scope);
    case 'mode':
      return client.setLoopMode({ ...loop, mode: wanted.mode });
  }
}

export function useLoopActions(projectId: string, scope: string): LoopActions {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const changeInFlight = useRef(false);
  const change = useMutation({
    mutationFn: (wanted: LoopChange) =>
      sendLoopChange({ client, loop: { projectId, scope }, wanted }),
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
    pause: (question, onChanged) => {
      start({ kind: 'pause', question }, onChanged);
    },
    resume: (onChanged) => {
      start({ kind: 'resume' }, onChanged);
    },
    setMode: (mode) => {
      start({ kind: 'mode', mode });
    },
    changing: change.isPending ? change.variables : null,
    failed: change.isError,
    error: change.error,
  };
}
