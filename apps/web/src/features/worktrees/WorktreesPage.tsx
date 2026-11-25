import { Button, EmptyState, RefreshIcon, SkeletonRows, WorktreeIcon } from '@crowd-control/ui';
import { useQuery } from '@tanstack/react-query';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { retryOnlyWhenTheServiceDidNotAnswer } from '../../lib/apiFailure.ts';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { useNow } from '../../lib/useNow.ts';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { UnknownProject } from '../projects/UnknownProject.tsx';
import { useRouteProject } from '../projects/useRouteProject.ts';
import { PruneSection } from './PruneSection.tsx';
import { WorktreeRow } from './WorktreeRow.tsx';
import { worktreesQueryKey } from './worktreeWords.ts';

const words = messages.worktrees;

function WorktreesOfProject({
  projectId,
  projectName,
}: {
  projectId: string;
  projectName: string;
}) {
  const client = useApiClient();
  const listing = useQuery({
    queryKey: worktreesQueryKey(projectId),
    queryFn: () => client.fleet.worktrees(projectId),
    retry: retryOnlyWhenTheServiceDidNotAnswer,
  });
  const now = useNow() ?? listing.dataUpdatedAt;
  useDocumentTitle(words.title(projectName));
  return (
    <div className="relative h-full overflow-y-auto">
      <div className="mx-auto flex max-w-4xl flex-col gap-6 px-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h1 className="text-xl font-semibold tracking-title">{words.title(projectName)}</h1>
          <Button
            size="sm"
            disabled={listing.isFetching}
            onClick={() => {
              void listing.refetch();
            }}
          >
            <RefreshIcon size="button" />
            {words.refresh}
          </Button>
        </div>
        {listing.data === undefined ? (
          listing.isError ? (
            <FailureNotice
              summary={words.loadFailed}
              error={listing.error}
              onRetry={() => {
                void listing.refetch();
              }}
            />
          ) : (
            <SkeletonRows label={words.loading} rows={4} />
          )
        ) : !listing.data.available ? (
          <EmptyState icon={<WorktreeIcon />} title={words.unavailable} />
        ) : (
          <>
            <ul aria-label={words.listLabel} className="flex flex-col gap-3">
              {listing.data.worktrees.map((worktree) => (
                <WorktreeRow
                  key={worktree.path}
                  projectId={projectId}
                  worktree={worktree}
                  now={now}
                />
              ))}
            </ul>
            {listing.data.canPrune ? <PruneSection projectId={projectId} /> : null}
          </>
        )}
      </div>
    </div>
  );
}

export function WorktreesPage() {
  const project = useRouteProject();
  if (project === null) return <UnknownProject />;
  return <WorktreesOfProject key={project.id} projectId={project.id} projectName={project.name} />;
}
