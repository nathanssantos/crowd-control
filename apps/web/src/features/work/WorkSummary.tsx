import { cx, FOCUS_RING, TasksIcon } from '@crowd-control/ui';
import { useQueries } from '@tanstack/react-query';
import { useId, useMemo } from 'react';
import { Link } from 'react-router';
import { retryOnlyWhenTheServiceDidNotAnswer } from '../../lib/apiFailure.ts';
import { projectsInOrder } from '../../lib/workspaceViews.ts';
import { messages } from '../../messages.ts';
import { useApiClient, usePanelStore } from '../../panelContext.ts';
import { workPath, workQueryKey } from './workViews.ts';

export function WorkSummary() {
  const client = useApiClient();
  const headingId = useId();
  const workspace = usePanelStore((state) => state.workspace);
  const projects = useMemo(() => projectsInOrder(workspace), [workspace]);
  const snapshots = useQueries({
    queries: projects.map((project) => ({
      queryKey: workQueryKey(project.id),
      queryFn: () => client.work(project.id),
      retry: retryOnlyWhenTheServiceDidNotAnswer,
    })),
  });
  const collected = projects.flatMap((project, index) => {
    const snapshot = snapshots[index]?.data?.snapshot;
    return snapshot ? [{ project, count: snapshot.items.length }] : [];
  });
  if (collected.length === 0) return null;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="text-base font-semibold tracking-title">
        {messages.work.homeLabel}
      </h2>
      <ul className="flex flex-wrap gap-2">
        {collected.map(({ project, count }) => (
          <li key={project.id}>
            <Link
              to={workPath()}
              className={cx(
                'inline-flex min-h-9 items-center gap-2 rounded-md border border-line bg-surface px-3 text-dense',
                'tabular-nums transition-colors duration-150 hover:bg-raised max-shell:min-h-11',
                FOCUS_RING,
              )}
            >
              <TasksIcon className="text-ink-muted" />
              {messages.work.homeCount(project.name, count)}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
