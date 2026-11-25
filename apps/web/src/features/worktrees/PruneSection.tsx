import type { PruneDecision, PruneResponse } from '@crowd-control/protocol';
import { Banner, Button, DoneIcon, RemoveIcon } from '@crowd-control/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { useSingleMutation } from '../fleet/useSingleMutation.ts';
import { PruneDialog } from './PruneDialog.tsx';
import { worktreeName, worktreesQueryKey } from './worktreeWords.ts';

const words = messages.worktrees;

function goesAway(decision: PruneDecision): boolean {
  return decision.action !== 'keep';
}

function Decisions({ title, decisions }: { title: string; decisions: PruneDecision[] }) {
  if (decisions.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-semibold tracking-label text-ink-muted uppercase">{title}</h3>
      <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-surface">
        {decisions.map((decision) => (
          <li key={decision.path} className="flex flex-col gap-0.5 px-4 py-2.5">
            <span className="font-mono text-dense font-medium break-all">
              {worktreeName(decision)}
            </span>
            <span className="text-dense text-ink-muted">{decision.reason}</span>
            {decision.backup === null ? null : (
              <span className="text-xs break-all text-ink-muted">
                {words.backupAt(decision.backup)}
              </span>
            )}
            {decision.archive === null ? null : (
              <span className="text-xs break-all text-ink-muted">
                {words.archivedAt(decision.archive)}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PruneSection({ projectId }: { projectId: string }) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const headingId = useId();
  const [shown, setShown] = useState<PruneResponse | null>(null);
  const [confirming, setConfirming] = useState(false);
  const plan = useSingleMutation((id: string) => client.fleet.prunePlan(id), setShown);
  const decisions = shown?.decisions ?? [];
  const goes = decisions.filter(goesAway);
  const stays = decisions.filter((decision) => !goesAway(decision));
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2 id={headingId} className="text-base font-semibold tracking-title">
          {words.planTitle}
        </h2>
        <Button
          size="sm"
          disabled={plan.running}
          onClick={() => {
            plan.run(projectId);
          }}
        >
          {plan.running ? words.planning : words.planOpen}
        </Button>
      </div>
      {plan.failed ? <FailureNotice summary={words.planFailed} error={plan.error} /> : null}
      {shown === null ? null : shown.applied ? (
        <>
          <Banner tone="success" role="status" icon={<DoneIcon />}>
            {words.applied(goes.length)}
          </Banner>
          <Decisions title={words.planGone} decisions={goes} />
          <Decisions title={words.planStays} decisions={stays} />
        </>
      ) : (
        <>
          {goes.length === 0 ? (
            <p className="text-dense text-ink-muted">{words.planNothing}</p>
          ) : null}
          <Decisions title={words.planGoes} decisions={goes} />
          {goes.length === 0 ? null : (
            <Button
              className="self-start"
              onClick={() => {
                setConfirming(true);
              }}
            >
              <RemoveIcon size="button" />
              {words.apply(goes.length)}
            </Button>
          )}
          <Decisions title={words.planStays} decisions={stays} />
        </>
      )}
      {confirming ? (
        <PruneDialog
          projectId={projectId}
          goes={goes}
          onPruned={(result) => {
            setShown(result);
            setConfirming(false);
            void queryClient.invalidateQueries({ queryKey: worktreesQueryKey(projectId) });
          }}
          onClose={() => {
            setConfirming(false);
          }}
        />
      ) : null}
    </section>
  );
}
