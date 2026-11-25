import type { MoveCardBody, MoveOutcome } from '@crowd-control/protocol';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { useApiClient } from '../../panelContext.ts';
import { workItemQueryKey, workQueryKey } from './workViews.ts';

export interface CardMove {
  start: (move: MoveCardBody) => void;
  forget: () => void;
  moving: boolean;
  outcome: MoveOutcome | null;
  failed: boolean;
  error: unknown;
}

export function useCardMove(
  projectId: string,
  key: string,
  onMoved: (status: string) => void,
): CardMove {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const moveInFlight = useRef(false);
  const mutation = useMutation({
    mutationFn: (move: MoveCardBody) => client.moveCard(projectId, key, move),
    onSuccess: (outcome) => {
      void queryClient.invalidateQueries({ queryKey: workQueryKey(projectId) });
      void queryClient.invalidateQueries({ queryKey: workItemQueryKey(projectId, key) });
      if (outcome.state === 'moved') onMoved(outcome.status);
    },
    onSettled: () => {
      moveInFlight.current = false;
    },
  });

  return {
    start: (move) => {
      if (moveInFlight.current) return;
      moveInFlight.current = true;
      mutation.mutate(move);
    },
    forget: () => {
      mutation.reset();
    },
    moving: mutation.isPending,
    outcome: mutation.data ?? null,
    failed: mutation.isError,
    error: mutation.error,
  };
}
