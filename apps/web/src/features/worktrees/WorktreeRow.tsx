import type { Worktree, WorktreeState } from '@crowd-control/protocol';
import {
  Badge,
  Button,
  DoneIcon,
  EditIcon,
  NotFoundIcon,
  OfflineIcon,
  StateChip,
  TextLink,
  type Tone,
  WorktreeIcon,
} from '@crowd-control/ui';
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { formatRelativeTime } from '../../lib/format.ts';
import { messages } from '../../messages.ts';
import { useApiClient, usePanelStore } from '../../panelContext.ts';
import { sessionPath } from '../fleet/fleetPaths.ts';
import { useSingleMutation } from '../fleet/useSingleMutation.ts';
import { worktreeName } from './worktreeWords.ts';

const words = messages.worktrees;

const LOOKS: Record<WorktreeState, { tone: Tone; icon: ReactNode }> = {
  clean: { tone: 'success', icon: <DoneIcon size="small" /> },
  changed: { tone: 'neutral', icon: <EditIcon size="small" /> },
  missing: { tone: 'danger', icon: <NotFoundIcon size="small" /> },
  unknown: { tone: 'muted', icon: <OfflineIcon size="small" /> },
};

function SessionsHere({ sessionIds }: { sessionIds: string[] }) {
  const sessions = usePanelStore((state) => state.workspace.sessions);
  const known = sessionIds.flatMap((id) => sessions[id] ?? []);
  return known.map((session) => (
    <TextLink key={session.id} asChild className="text-dense max-shell:min-h-11">
      <Link to={sessionPath(session.id)}>{session.title}</Link>
    </TextLink>
  ));
}

export interface WorktreeRowProps {
  projectId: string;
  worktree: Worktree;
  now: number;
}

export function WorktreeRow({ projectId, worktree, now }: WorktreeRowProps) {
  const client = useApiClient();
  const navigate = useNavigate();
  const name = worktreeName(worktree);
  const open = useSingleMutation(
    (path: string) => client.fleet.openSession(projectId, path),
    ({ sessionId }) => {
      void navigate(sessionPath(sessionId));
    },
  );
  const look = LOOKS[worktree.state];
  const commit =
    worktree.lastCommitAt === null ? null : formatRelativeTime(worktree.lastCommitAt, now);
  const created = worktree.createdAt === null ? null : formatRelativeTime(worktree.createdAt, now);
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <WorktreeIcon className="text-ink-muted" />
        <span className="min-w-0 font-mono text-sm font-medium break-all">{name}</span>
        {worktree.main ? <Badge tone="accent">{words.main}</Badge> : null}
        {worktree.branch === null ? <Badge>{words.detached}</Badge> : null}
        {worktree.locked ? <Badge>{words.locked}</Badge> : null}
        <span className="ml-auto">
          <StateChip tone={look.tone} icon={look.icon} label={words.states[worktree.state]} />
        </span>
      </span>
      <span className="font-mono text-xs break-all text-ink-muted">{worktree.path}</span>
      <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-muted tabular-nums empty:hidden">
        {worktree.changedFiles === 0 ? null : (
          <span>{words.changedFiles(worktree.changedFiles)}</span>
        )}
        {commit === null ? null : <span>{words.lastCommit(commit)}</span>}
        {created === null ? null : <span>{words.created(created)}</span>}
        {worktree.sessionIds.length === 0 ? null : (
          <span>{words.sessions(worktree.sessionIds.length)}</span>
        )}
      </span>
      {worktree.state === 'missing' ? null : (
        <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button
            size="sm"
            aria-label={words.openSessionOf(name)}
            disabled={open.running}
            onClick={() => {
              open.run(worktree.path);
            }}
          >
            {open.running ? words.opening : words.openSession}
          </Button>
          <SessionsHere sessionIds={worktree.sessionIds} />
        </span>
      )}
      {open.failed ? <FailureNotice summary={words.openFailed} error={open.error} /> : null}
    </li>
  );
}
