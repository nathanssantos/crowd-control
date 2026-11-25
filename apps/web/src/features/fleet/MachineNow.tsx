import {
  heavyWorkInOrder,
  type HeavyWorkView,
  machineBudget,
  requestsInLine,
  type RequestView,
} from '@crowd-control/core';
import { HeavyWorkIcon, PulseDot, QueuedIcon, RequestIcon, StateChip } from '@crowd-control/ui';
import { useId, useMemo } from 'react';
import { ElapsedSince } from '../pendings/ElapsedSince.tsx';
import { messages } from '../../messages.ts';
import { usePanelStore } from '../../panelContext.ts';
import { holderNames } from './holderWords.ts';
import { LeaveLineButton } from './LeaveLineButton.tsx';

const words = messages.fleet;

function HeavyWorkRow({ work }: { work: HeavyWorkView }) {
  const workspace = usePanelStore((state) => state.workspace);
  const projectName = workspace.projects[work.projectId]?.name ?? work.projectId;
  const runs = work.state === 'running';
  const holders = holderNames(workspace, work);
  return (
    <li className="flex flex-col gap-1 px-4 py-3">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <HeavyWorkIcon className="text-ink-muted" />
        <span className="text-sm font-medium">{work.label}</span>
        <span className="text-xs text-ink-muted">{projectName}</span>
        <span className="ml-auto flex items-center gap-2 text-xs text-ink-muted">
          <ElapsedSince startedAt={Date.parse(work.since)} />
          <StateChip
            tone={runs ? 'accent' : 'neutral'}
            icon={runs ? <PulseDot /> : <QueuedIcon size="small" />}
            label={runs ? words.heavyRunning : words.heavyWaiting}
          />
        </span>
      </span>
      <span className="truncate font-mono text-xs text-ink-muted">{work.command}</span>
      <span className="text-xs text-ink-muted">
        {runs
          ? words.heavyUses(work.resources)
          : holders === ''
            ? words.heavyWaitsItsTurn
            : words.heavyWaitsFor(holders)}
      </span>
    </li>
  );
}

function RequestInLineRow({ request }: { request: RequestView }) {
  const projectName = usePanelStore((state) => state.workspace.projects[request.projectId]?.name);
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <RequestIcon className="text-ink-muted" />
      <span className="flex min-w-0 flex-1 basis-40 flex-col">
        <span className="line-clamp-2 text-sm wrap-break-word">
          {request.text === '' ? messages.home.requestWithoutText : request.text}
        </span>
        <span className="text-xs text-ink-muted">{projectName}</span>
      </span>
      <LeaveLineButton request={request} />
    </li>
  );
}

const LIST_CLASSES =
  'flex flex-col divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface';

export function MachineNow() {
  const workspace = usePanelStore((state) => state.workspace);
  const headingId = useId();
  const heavy = useMemo(() => heavyWorkInOrder(workspace), [workspace]);
  const inLine = useMemo(() => requestsInLine(workspace), [workspace]);
  const budget = machineBudget(workspace);
  const waiting = inLine.filter((request) => request.inLine !== undefined);
  if (heavy.length === 0 && waiting.length === 0) return null;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="text-base font-semibold tracking-title">
        {words.machineTitle}
      </h2>
      {heavy.length === 0 ? null : (
        <ul aria-label={words.heavyListLabel} className={LIST_CLASSES}>
          {heavy.map((work) => (
            <HeavyWorkRow key={work.toolUseId} work={work} />
          ))}
        </ul>
      )}
      {waiting.length === 0 ? null : (
        <div className="flex flex-col gap-2">
          <p className="text-dense text-ink-muted">{words.inLine(budget.running, budget.limit)}</p>
          <ul aria-label={words.lineListLabel} className={LIST_CLASSES}>
            {waiting.map((request) => (
              <RequestInLineRow key={request.id} request={request} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
