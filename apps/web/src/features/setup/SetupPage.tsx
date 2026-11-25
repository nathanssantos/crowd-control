import type { SetupReport } from '@crowd-control/protocol';
import {
  Banner,
  Button,
  DoneIcon,
  EmptyState,
  RefreshIcon,
  SetupIcon,
  SkeletonRows,
  WarningIcon,
} from '@crowd-control/ui';
import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect, useId } from 'react';
import { useNavigate } from 'react-router';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { signalGuide } from '../../guides/signals.ts';
import { retryOnlyWhenTheServiceDidNotAnswer } from '../../lib/apiFailure.ts';
import { formatRelativeTime } from '../../lib/format.ts';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { useNow } from '../../lib/useNow.ts';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { UnknownProject } from '../projects/UnknownProject.tsx';
import { useRouteProject } from '../projects/useRouteProject.ts';
import { useCreateRequest } from '../requests/useCreateRequest.ts';
import { AdapterSection } from './AdapterSection.tsx';
import { PermissionPolicySection } from './PermissionPolicySection.tsx';

function Region({ title, children }: { title: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h2 id={headingId} className="text-base font-semibold tracking-title">
        {title}
      </h2>
      {children}
    </section>
  );
}

function MissingItems({ names, fixes }: { names: string[]; fixes: SetupReport['fixes'] }) {
  return (
    <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-surface">
      {names.map((name) => (
        <li key={name} className="flex flex-col gap-0.5 px-4 py-3">
          <span className="font-mono text-dense font-medium">{name}</span>
          <span className="text-dense wrap-break-word text-ink-muted">
            {fixes[name] ?? messages.setup.noFix}
          </span>
        </li>
      ))}
    </ul>
  );
}

function KeyNames({ names }: { names: string[] }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {names.map((name) => (
        <li key={name} className="rounded-sm bg-raised px-1.5 py-0.5 font-mono text-xs">
          {name}
        </li>
      ))}
    </ul>
  );
}

function Report({ report }: { report: SetupReport }) {
  const missing = report.missingRequired.length;
  return (
    <>
      {missing === 0 ? (
        <Banner tone="success" role="status" icon={<DoneIcon />}>
          {messages.setup.allReady}
        </Banner>
      ) : (
        <Banner tone="neutral" role="status" icon={<WarningIcon active />}>
          {messages.setup.missing(missing)}
        </Banner>
      )}
      {missing === 0 ? null : (
        <Region title={messages.setup.required}>
          <MissingItems names={report.missingRequired} fixes={report.fixes} />
        </Region>
      )}
      {report.missingOptional.length === 0 ? null : (
        <Region title={messages.setup.optional}>
          <MissingItems names={report.missingOptional} fixes={report.fixes} />
        </Region>
      )}
      {report.missingKeys.length === 0 ? null : (
        <Region title={messages.setup.missingKeys}>
          <KeyNames names={report.missingKeys} />
        </Region>
      )}
      {report.presentKeys.length === 0 ? null : (
        <Region title={messages.setup.presentKeys}>
          <p className="text-dense text-ink-muted">{messages.setup.keysNote}</p>
          <KeyNames names={report.presentKeys} />
          {report.keysFile === null ? null : (
            <p className="text-xs text-ink-muted">
              {messages.setup.keysFile}:{' '}
              <span className="font-mono break-all text-ink">{report.keysFile}</span>
            </p>
          )}
        </Region>
      )}
    </>
  );
}

function SetupOfProject({ projectId, projectName }: { projectId: string; projectName: string }) {
  const client = useApiClient();
  const navigate = useNavigate();
  const check = useQuery({
    queryKey: ['setup', projectId],
    queryFn: () => client.checkSetup(projectId),
    retry: retryOnlyWhenTheServiceDidNotAnswer,
    staleTime: Infinity,
    gcTime: 0,
  });
  const request = useCreateRequest((response) => {
    void navigate(`/sessions/${encodeURIComponent(response.sessionId)}`);
  });
  useDocumentTitle(messages.setup.title(projectName));

  useEffect(() => {
    signalGuide('setup-opened');
  }, []);

  const now = useNow() ?? check.dataUpdatedAt;
  const report = check.data?.report ?? null;
  const checked = report === null ? null : formatRelativeTime(report.checkedAt, now);
  const available = check.data?.available ?? true;

  return (
    <div className="relative h-full overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="min-w-0 basis-full text-xl font-semibold tracking-title wrap-break-word sm:flex-1 sm:basis-0">
            {messages.setup.title(projectName)}
          </h1>
          {checked === null || check.isFetching ? null : (
            <span className="text-xs text-ink-muted tabular-nums">
              {messages.setup.checked(checked)}
            </span>
          )}
          <Button
            size="sm"
            disabled={check.isFetching}
            onClick={() => {
              void check.refetch();
            }}
          >
            <RefreshIcon size="button" />
            {messages.setup.checkAgain}
          </Button>
        </div>
        <div data-tour="setup-check" className="flex flex-col gap-5">
          {check.isFetching ? (
            <SkeletonRows label={messages.setup.checking} rows={4} />
          ) : check.isError ? (
            <FailureNotice
              summary={messages.setup.failed}
              error={check.error}
              onRetry={() => {
                void check.refetch();
              }}
            />
          ) : !available || report === null ? (
            <EmptyState icon={<SetupIcon />} title={messages.setup.unavailable} />
          ) : (
            <>
              <Report report={report} />
              <div className="flex flex-col gap-2">
                <Button
                  variant="primary"
                  className="self-start"
                  disabled={request.sending}
                  onClick={() => {
                    request.send({
                      projectId,
                      text: messages.setup.solveRequest,
                      target: { kind: 'new' },
                    });
                  }}
                >
                  {request.sending ? messages.setup.solving : messages.setup.solve}
                </Button>
                {request.failed ? (
                  <FailureNotice summary={messages.setup.solveFailed} error={request.error} />
                ) : null}
              </div>
            </>
          )}
        </div>
        <PermissionPolicySection projectId={projectId} />
        <AdapterSection projectId={projectId} />
      </div>
    </div>
  );
}

export function SetupPage() {
  const project = useRouteProject();
  if (project === null) return <UnknownProject />;
  return <SetupOfProject key={project.id} projectId={project.id} projectName={project.name} />;
}
