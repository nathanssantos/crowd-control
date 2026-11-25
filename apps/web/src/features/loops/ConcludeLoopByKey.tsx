import { loopStatus } from '@crowd-control/core';
import { SkeletonRows } from '@crowd-control/ui';
import { useQuery } from '@tanstack/react-query';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { retryOnlyWhenTheServiceDidNotAnswer } from '../../lib/apiFailure.ts';
import { useCurrentTime } from '../../lib/useNow.ts';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { ConcludeLoopDialog } from './ConcludeLoopDialog.tsx';
import { loopQueryKey, openItemsOf } from './loopStatus.ts';

export interface ConcludeLoopByKeyProps {
  projectId: string;
  scope: string;
  title: string;
  onClose: () => void;
}

export function ConcludeLoopByKey({ projectId, scope, title, onClose }: ConcludeLoopByKeyProps) {
  const client = useApiClient();
  const now = useCurrentTime();
  const { data, isError, error, refetch } = useQuery({
    queryKey: loopQueryKey(projectId, scope),
    queryFn: () => client.loop(projectId, scope),
    retry: retryOnlyWhenTheServiceDidNotAnswer,
  });
  return (
    <ConcludeLoopDialog
      projectId={projectId}
      scope={scope}
      title={title}
      openItems={data === undefined ? 0 : openItemsOf(data)}
      running={data !== undefined && loopStatus(data, new Date(now)).kind === 'running'}
      unknown={data === undefined}
      onClose={onClose}
    >
      {data !== undefined ? null : isError ? (
        <FailureNotice
          summary={messages.loops.loadFailed}
          error={error}
          onRetry={() => {
            void refetch();
          }}
        />
      ) : (
        <SkeletonRows label={messages.loops.readingItems} rows={1} />
      )}
    </ConcludeLoopDialog>
  );
}
