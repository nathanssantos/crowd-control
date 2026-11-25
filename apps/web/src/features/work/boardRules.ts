import { moveDestinations } from '@crowd-control/core';
import type { BoardRules } from '@crowd-control/protocol';
import { useQuery } from '@tanstack/react-query';
import { retryOnlyWhenTheServiceDidNotAnswer } from '../../lib/apiFailure.ts';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';

export interface BoardRulesReading {
  rules: BoardRules | null;
  failed: boolean;
  error: unknown;
}

export function boardRulesQueryKey(projectId: string): string[] {
  return ['board-rules', projectId];
}

export function useBoardRules(projectId: string, enabled: boolean): BoardRulesReading {
  const client = useApiClient();
  const reading = useQuery({
    queryKey: boardRulesQueryKey(projectId),
    queryFn: () => client.boardRules(projectId),
    enabled,
    retry: retryOnlyWhenTheServiceDidNotAnswer,
  });
  return {
    rules: reading.data?.rules ?? null,
    failed: reading.isError,
    error: reading.error,
  };
}

export function destinationsOf(rules: BoardRules | null, status: string): string[] {
  return rules === null ? [] : moveDestinations(rules, status);
}

export function whatTheBoardAllows(rules: BoardRules | null): string | null {
  if (rules === null) return null;
  if (rules.blockedBy !== null) return messages.board.blockedBy[rules.blockedBy];
  if (rules.mover !== 'claim') return null;
  const last = rules.claimPath.at(-1);
  return last === undefined
    ? null
    : messages.board.claimOnly(rules.claimPath.slice(0, -1).join(', '), last);
}
