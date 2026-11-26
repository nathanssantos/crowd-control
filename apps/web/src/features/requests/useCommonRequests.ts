import type { WorkAction } from '@crowd-control/protocol';
import { useQuery } from '@tanstack/react-query';
import { retryOnlyWhenTheServiceDidNotAnswer } from '../../lib/apiFailure.ts';
import { useApiClient } from '../../panelContext.ts';
import { workActionsQueryKey } from '../work/workActions.ts';

const NO_ACTIONS: WorkAction[] = [];

export function useCommonRequests(projectId: string): WorkAction[] {
  const client = useApiClient();
  const { data } = useQuery({
    queryKey: workActionsQueryKey(projectId),
    queryFn: () => client.workActions(projectId),
    retry: retryOnlyWhenTheServiceDidNotAnswer,
    enabled: projectId !== '',
  });
  return data?.actions ?? NO_ACTIONS;
}
