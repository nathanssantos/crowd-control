import {
  PROJECT_CONFIG_FILE,
  type PermissionPolicy,
  type PolicyProblem,
} from '@crowd-control/protocol';
import { SkeletonRows } from '@crowd-control/ui';
import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { retryOnlyWhenTheServiceDidNotAnswer } from '../../lib/apiFailure.ts';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';

const words = messages.policy;

function problemSentence(problem: PolicyProblem): string {
  const kinds = words.problemKinds;
  switch (problem.code) {
    case 'invalid_mode':
      return kinds.invalid_mode(problem.detail);
    case 'invalid_rule':
      return kinds.invalid_rule(problem.position, problem.detail);
    case 'too_many_rules':
      return kinds.too_many_rules(Number(problem.detail));
    case 'invalid_permissions':
      return kinds.invalid_permissions;
    case 'not_readable':
      return kinds.not_readable;
  }
}

function Declared({ policy }: { policy: PermissionPolicy }) {
  return (
    <dl className="flex flex-col divide-y divide-line rounded-lg border border-line bg-surface">
      <div className="flex flex-col gap-1 px-4 py-3">
        <dt className="text-xs font-medium text-ink-muted">{words.initialMode}</dt>
        <dd className="text-sm font-medium">
          {policy.initialMode === null
            ? words.initialModeNone
            : messages.permissionModes[policy.initialMode]}
        </dd>
        <dd className="text-xs text-ink-muted">{words.initialModeNote}</dd>
      </div>
      <div className="flex flex-col gap-1.5 px-4 py-3">
        <dt className="text-xs font-medium text-ink-muted">{words.deny}</dt>
        <dd>
          {policy.deny.length === 0 ? (
            <span className="text-dense text-ink-muted">{words.denyNone}</span>
          ) : (
            <ul className="flex flex-wrap gap-1.5">
              {policy.deny.map((rule) => (
                <li
                  key={rule}
                  className="rounded-sm bg-raised px-1.5 py-0.5 font-mono text-xs break-all"
                >
                  {rule}
                </li>
              ))}
            </ul>
          )}
        </dd>
        <dd className="text-xs text-pretty text-ink-muted">{words.denyNote}</dd>
      </div>
    </dl>
  );
}

export function PermissionPolicySection({ projectId }: { projectId: string }) {
  const client = useApiClient();
  const headingId = useId();
  const policy = useQuery({
    queryKey: ['permission-policy', projectId],
    queryFn: () => client.permissionPolicy(projectId),
    retry: retryOnlyWhenTheServiceDidNotAnswer,
  });
  return (
    <section data-tour="setup-policy" aria-labelledby={headingId} className="flex flex-col gap-2">
      <h2 id={headingId} className="text-base font-semibold tracking-title">
        {words.title}
      </h2>
      {policy.data === undefined ? (
        policy.isError ? (
          <FailureNotice
            summary={words.failed}
            error={policy.error}
            onRetry={() => {
              void policy.refetch();
            }}
          />
        ) : (
          <SkeletonRows label={words.loading} rows={2} />
        )
      ) : (
        <>
          {policy.data.declared ? (
            <Declared policy={policy.data} />
          ) : (
            <p className="text-dense text-pretty text-ink-muted">{words.none}</p>
          )}
          {policy.data.problems.length === 0 ? null : (
            <div className="flex flex-col gap-1">
              <h3 className="text-xs font-semibold tracking-label text-ink-muted uppercase">
                {words.problems}
              </h3>
              <ul className="flex flex-col gap-0.5 text-dense text-danger-ink">
                {policy.data.problems.map((problem, index) => (
                  <li key={index}>{problemSentence(problem)}</li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-pretty text-ink-muted">
            {policy.data.declared ? words.nextStart : words.howToDeclare(PROJECT_CONFIG_FILE)}
          </p>
        </>
      )}
    </section>
  );
}
