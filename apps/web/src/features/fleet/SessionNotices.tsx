import { machineBudget, type SessionSummary } from '@crowd-control/core';
import { Banner, HeavyWorkIcon, QueuedIcon, StoppedIcon } from '@crowd-control/ui';
import { useMemo } from 'react';
import { messages } from '../../messages.ts';
import { usePanelStore } from '../../panelContext.ts';
import { holderNames } from './holderWords.ts';
import { LeaveLineButton } from './LeaveLineButton.tsx';
import { ResumeButton } from './ResumeButton.tsx';

const words = messages.fleet;

export function SessionNotices({ session }: { session: SessionSummary }) {
  const workspace = usePanelStore((state) => state.workspace);
  const inLine = useMemo(
    () =>
      Object.values(workspace.requests).filter(
        (request) =>
          request.sessionId === session.id &&
          request.state === 'queued' &&
          request.inLine !== undefined,
      ),
    [workspace.requests, session.id],
  );
  const held = useMemo(
    () =>
      Object.values(workspace.heavyWork).filter(
        (work) => work.sessionId === session.id && work.state === 'waiting',
      ),
    [workspace.heavyWork, session.id],
  );
  const budget = machineBudget(workspace);
  const resumable = session.state === 'stopped' || session.state === 'failed';
  if (inLine.length === 0 && held.length === 0 && !resumable) return null;
  return (
    <div className="flex shrink-0 flex-col gap-2">
      {held.map((work) => {
        const holders = holderNames(workspace, work);
        return (
          <Banner key={work.toolUseId} tone="neutral" role="status" icon={<HeavyWorkIcon />}>
            <p className="font-medium">{words.heldInThisSession(work.label)}</p>
            <p className="text-xs">{holders === '' ? words.heldNobody : words.heldBy(holders)}</p>
          </Banner>
        );
      })}
      {inLine.map((request) => (
        <Banner
          key={request.id}
          tone="neutral"
          role="status"
          icon={<QueuedIcon />}
          action={<LeaveLineButton request={request} />}
        >
          <p className="font-medium">{words.inLineTitle}</p>
          <p className="text-xs">{words.inLine(budget.running, budget.limit)}</p>
        </Banner>
      ))}
      {resumable && inLine.length === 0 ? (
        <Banner
          tone="neutral"
          role="status"
          icon={<StoppedIcon />}
          action={<ResumeButton session={session} />}
        >
          {session.state === 'failed' ? words.failedNotice : words.stoppedNotice}
        </Banner>
      ) : null}
    </div>
  );
}
