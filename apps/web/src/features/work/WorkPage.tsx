import type { ProjectView } from '@crowd-control/core';
import type { WorkItem, WorkResponse } from '@crowd-control/protocol';
import {
  Button,
  EmptyState,
  RefreshIcon,
  SegmentedRadio,
  SkeletonRows,
  Spinner,
  TasksIcon,
} from '@crowd-control/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { signalGuide } from '../../guides/signals.ts';
import { retryOnlyWhenTheServiceDidNotAnswer } from '../../lib/apiFailure.ts';
import { formatDuration, formatRelativeTime } from '../../lib/format.ts';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { useNow } from '../../lib/useNow.ts';
import { projectsInOrder } from '../../lib/workspaceViews.ts';
import { messages } from '../../messages.ts';
import { useApiClient, usePanelStore } from '../../panelContext.ts';
import { useShellActions } from '../shell/shellActions.ts';
import { OpenReviews } from './OpenReviews.tsx';
import { SourceNotice } from './SourceNotice.tsx';
import { useWorkPresentation } from './useWorkPresentation.ts';
import { WorkBoard, WorkTable } from './WorkItems.tsx';
import { isWorkPresentation, type WorkPresentation, workQueryKey } from './workViews.ts';

const SHORTEST_ELAPSED_MS = 1000;

interface ProjectWorkProps {
  project: ProjectView;
  presentation: WorkPresentation;
}

function ProjectWork({ project, presentation }: ProjectWorkProps) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const { openRequestDialog } = useShellActions();
  const headingId = useId();
  const collecting = useRef(false);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const last = useQuery({
    queryKey: workQueryKey(project.id),
    queryFn: () => client.work(project.id),
    retry: retryOnlyWhenTheServiceDidNotAnswer,
  });
  const collection = useMutation({
    mutationFn: () => client.refreshWork(project.id),
    onSuccess: (response: WorkResponse) => {
      queryClient.setQueryData(workQueryKey(project.id), response);
    },
    onSettled: () => {
      collecting.current = false;
    },
  });

  const collect = () => {
    if (collecting.current) return;
    collecting.current = true;
    setStartedAt(Date.now());
    collection.mutate();
  };

  const ask = (item: WorkItem) => {
    openRequestDialog({
      projectId: project.id,
      text: messages.work.requestText(item.key, item.title, item.url),
    });
  };

  const now = useNow() ?? last.dataUpdatedAt;
  const snapshot = last.data?.snapshot ?? null;
  const available = last.data?.available ?? true;
  const collected = snapshot === null ? null : formatRelativeTime(snapshot.collectedAt, now);
  const Items = presentation === 'board' ? WorkBoard : WorkTable;

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 id={headingId} className="text-base font-semibold tracking-title">
          {project.name}
        </h2>
        {collected === null ? null : (
          <span className="text-xs text-ink-muted tabular-nums">
            {messages.work.collected(collected)}
          </span>
        )}
        {available ? (
          <span className="ml-auto flex flex-wrap items-center gap-2">
            {collection.isPending ? (
              <span role="status" className="flex items-center gap-1.5 text-xs text-ink-muted">
                <Spinner />
                {messages.work.refreshing}
                {startedAt === null ? null : (
                  <span aria-hidden="true" className="tabular-nums">
                    {formatDuration(Math.max(SHORTEST_ELAPSED_MS, now - startedAt))}
                  </span>
                )}
              </span>
            ) : null}
            <Button
              size="sm"
              data-tour="work-refresh"
              disabled={collection.isPending}
              onClick={collect}
            >
              <RefreshIcon size="button" />
              {messages.work.refresh(project.name)}
            </Button>
          </span>
        ) : null}
      </div>
      {collection.isError ? (
        <FailureNotice
          summary={messages.work.refreshFailed}
          error={collection.error}
          onRetry={collect}
        />
      ) : null}
      {last.isPending ? (
        <SkeletonRows label={messages.work.loading} rows={3} />
      ) : last.isError ? (
        <FailureNotice
          summary={messages.work.loadFailed}
          error={last.error}
          onRetry={() => {
            void last.refetch();
          }}
        />
      ) : !available ? (
        <p className="text-dense text-ink-muted">{messages.work.unavailable}</p>
      ) : snapshot === null ? (
        <p className="text-dense text-ink-muted">{messages.work.neverCollected}</p>
      ) : (
        <>
          <SourceNotice name={messages.work.sources.tasks} source={snapshot.sources.tasks} />
          {snapshot.sources.tasks.state !== 'ok' ? null : snapshot.items.length === 0 ? (
            <p className="text-dense text-ink-muted">{messages.work.noItems}</p>
          ) : (
            <Items snapshot={snapshot} projectName={project.name} now={now} onAsk={ask} />
          )}
          <OpenReviews
            projectName={project.name}
            reviews={snapshot.reviews}
            source={snapshot.sources.code}
          />
        </>
      )}
    </section>
  );
}

export function WorkPage() {
  const workspace = usePanelStore((state) => state.workspace);
  const projects = useMemo(() => projectsInOrder(workspace), [workspace]);
  const view = useWorkPresentation();
  useDocumentTitle(messages.work.title);

  useEffect(() => {
    signalGuide('work-opened');
  }, []);

  return (
    <div className="relative h-full overflow-y-auto">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h1 className="text-xl font-semibold tracking-title">{messages.work.title}</h1>
          <span data-tour="work-presentation" className="inline-flex">
            <SegmentedRadio
              label={messages.work.presentation}
              labelHidden
              value={view.presentation}
              segments={[
                { value: 'list', label: messages.work.list },
                { value: 'board', label: messages.work.board },
              ]}
              onValueChange={(picked) => {
                if (isWorkPresentation(picked)) view.choose(picked);
              }}
            />
          </span>
        </div>
        {projects.length === 0 ? (
          <EmptyState icon={<TasksIcon />} title={messages.work.noProjects} />
        ) : (
          projects.map((project) => (
            <ProjectWork key={project.id} project={project} presentation={view.presentation} />
          ))
        )}
      </div>
    </div>
  );
}
