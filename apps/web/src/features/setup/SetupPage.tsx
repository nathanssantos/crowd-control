import { firstStepToDo, setupSteps, type SetupStepId } from '@crowd-control/core';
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
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect, useId, useState } from 'react';
import { Link, useNavigate } from 'react-router';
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
import { useShellActions } from '../shell/shellActions.ts';
import { workPath } from '../work/workViews.ts';
import { AdapterSection } from './AdapterSection.tsx';
import { Checklist } from './Checklist.tsx';
import { ConnectionList } from './ConnectionList.tsx';
import { ConnectionsPanel } from './ConnectionsPanel.tsx';
import { PermissionPolicySection } from './PermissionPolicySection.tsx';
import { type SetupTab, SetupTabs } from './SetupTabs.tsx';
import { IdentityStep } from './steps/IdentityStep.tsx';
import { type AskedKey, KeysStep } from './steps/KeysStep.tsx';
import { NotesStep } from './steps/NotesStep.tsx';
import { ToolsStep } from './steps/ToolsStep.tsx';
import { useOnceAtATime } from './steps/useOnceAtATime.ts';
import { useTerminalDesk } from './terminal/useTerminalDesk.ts';
import { useOpenedSteps } from './useOpenedSteps.ts';

const words = messages.setup;

function NextStep({ projectId }: { projectId: string }) {
  const headingId = useId();
  const navigate = useNavigate();
  const { openRequestDialog } = useShellActions();
  const request = useCreateRequest((response) => {
    void navigate(`/sessions/${encodeURIComponent(response.sessionId)}`);
  });
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h2 id={headingId} className="text-base font-semibold tracking-title">
        {words.next}
      </h2>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          onClick={() => {
            openRequestDialog({ projectId, text: '' });
          }}
        >
          {words.nextRequest}
        </Button>
        <Button asChild>
          <Link to={workPath()}>{words.nextTasks}</Link>
        </Button>
        <Button
          variant="ghost"
          disabled={request.sending}
          onClick={() => {
            request.send({ projectId, text: words.solveRequest, target: { kind: 'new' } });
          }}
        >
          {request.sending ? words.solving : words.solve}
        </Button>
      </div>
      <p className="text-xs text-pretty text-ink-muted">{words.solveHint}</p>
      {request.failed ? <FailureNotice summary={words.solveFailed} error={request.error} /> : null}
    </section>
  );
}

function useProjectSetup(projectId: string) {
  const client = useApiClient();
  const queries = useQueryClient();
  const detailsKey = ['setup-details', projectId];
  const connectionsKey = ['connections', projectId];
  const check = useQuery({
    queryKey: ['setup', projectId],
    queryFn: () => client.checkSetup(projectId),
    retry: retryOnlyWhenTheServiceDidNotAnswer,
    staleTime: Infinity,
    gcTime: 0,
  });
  const details = useQuery({
    queryKey: detailsKey,
    queryFn: () => client.setupDetails(projectId),
    retry: retryOnlyWhenTheServiceDidNotAnswer,
    gcTime: 0,
  });
  const connections = useQuery({
    queryKey: connectionsKey,
    queryFn: () => client.connections(projectId),
    retry: retryOnlyWhenTheServiceDidNotAnswer,
    gcTime: 0,
  });
  const checkingConnections = useOnceAtATime();
  const readDetailsAgain = () => queries.refetchQueries({ queryKey: detailsKey });
  return {
    check,
    details,
    connections,
    checkingConnections,
    checkConnections: () => {
      checkingConnections.run(async () => {
        queries.setQueryData(connectionsKey, await client.checkConnections(projectId));
      });
    },
    saveKey: async (name: string, body: Parameters<typeof client.saveSetupKey>[2]) => {
      await client.saveSetupKey(projectId, name, body);
      await readDetailsAgain();
    },
    saveIdentity: async (body: Parameters<typeof client.saveSetupIdentity>[1]) => {
      await client.saveSetupIdentity(projectId, body);
      await readDetailsAgain();
    },
    decideNote: async (body: Parameters<typeof client.decideSetupNote>[1]) => {
      await client.decideSetupNote(projectId, body);
      await readDetailsAgain();
    },
  };
}

function SetupOfProject({ projectId, projectName }: { projectId: string; projectName: string }) {
  const setup = useProjectSetup(projectId);
  const { check, details, connections, checkingConnections } = setup;
  const [tab, setTab] = useState<SetupTab>('steps');
  const openedSteps = useOpenedSteps();
  const [askedKey, setAskedKey] = useState<AskedKey | null>(null);
  const desk = useTerminalDesk(() => {
    void check.refetch();
  });
  useDocumentTitle(words.title(projectName));

  useEffect(() => {
    signalGuide('setup-opened');
  }, []);

  const now = useNow() ?? check.dataUpdatedAt;
  const report = check.data?.report ?? null;
  const known = details.data?.details ?? null;
  const checkedConnections =
    connections.data?.checkedAt == null ? null : connections.data.connections;
  const steps = setupSteps({ report, details: known, connections: checkedConnections });
  const missing = steps.filter((step) => step.state === 'missing').length;
  const everyStepRead = report !== null && known !== null;
  const checkedWhen = report === null ? null : formatRelativeTime(report.checkedAt, now);
  const available = check.data?.available ?? true;

  const goToKey = (name: string) => {
    setTab('steps');
    openedSteps.onToggle('keys', true);
    setAskedKey((before) => ({ name, times: (before?.times ?? 0) + 1 }));
  };

  const detailsOr = (content: (found: NonNullable<typeof known>) => ReactNode): ReactNode => {
    if (known !== null) return content(known);
    if (details.isError) {
      return (
        <FailureNotice
          summary={words.detailsFailed}
          error={details.error}
          onRetry={() => {
            void details.refetch();
          }}
        />
      );
    }
    if (details.data?.available === false) {
      return <p className="text-dense text-ink-muted">{words.noAdapter}</p>;
    }
    return <SkeletonRows label={messages.loading} rows={3} />;
  };

  const contentOf: Record<SetupStepId, () => ReactNode> = {
    tools: () => {
      if (check.isError) {
        return (
          <FailureNotice
            summary={words.failed}
            error={check.error}
            onRetry={() => {
              void check.refetch();
            }}
          />
        );
      }
      if (report === null) return <SkeletonRows label={words.checking} rows={4} />;
      return (
        <ToolsStep
          report={report}
          busy={desk.busy}
          onRun={(item) => {
            setTab('terminal');
            desk.open({ kind: 'setup_fix', projectId, item });
          }}
        />
      );
    },
    keys: () =>
      detailsOr((found) => <KeysStep keys={found.keys} asked={askedKey} save={setup.saveKey} />),
    identity: () =>
      detailsOr((found) => (
        <IdentityStep
          identity={found.identity}
          foundLogin={report?.codeHostLogin ?? null}
          save={setup.saveIdentity}
        />
      )),
    notes: () => detailsOr((found) => <NotesStep notes={found.notes} decide={setup.decideNote} />),
    proof: () => (
      <>
        <p className="text-dense text-pretty text-ink-muted">{words.proofIntro}</p>
        {checkingConnections.busy ? (
          <SkeletonRows label={words.proofRunning} rows={3} />
        ) : checkedConnections === null ? null : (
          <ConnectionList connections={checkedConnections} onGoToKey={goToKey} />
        )}
        {checkingConnections.failure === null ? null : (
          <FailureNotice
            summary={messages.connections.failed}
            error={checkingConnections.failure}
          />
        )}
        <Button
          className="self-start"
          disabled={checkingConnections.busy}
          onClick={setup.checkConnections}
        >
          {checkingConnections.busy ? words.proofRunning : words.proofRun}
        </Button>
      </>
    ),
  };

  const header = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <h1 className="min-w-0 basis-full text-xl font-semibold tracking-title wrap-break-word sm:flex-1 sm:basis-0">
        {words.title(projectName)}
      </h1>
      {checkedWhen === null || check.isFetching ? null : (
        <span className="text-xs text-ink-muted tabular-nums">{words.checked(checkedWhen)}</span>
      )}
      <Button
        size="sm"
        disabled={check.isFetching}
        onClick={() => {
          void check.refetch();
          void details.refetch();
        }}
      >
        <RefreshIcon size="button" />
        {words.checkAgain}
      </Button>
    </div>
  );

  return (
    <SetupTabs
      tab={tab}
      onTabChange={setTab}
      header={header}
      desk={desk}
      steps={
        <>
          {available ? (
            <div data-tour="setup-check" className="flex flex-col gap-5">
              {everyStepRead ? (
                <Banner
                  tone={missing === 0 ? 'success' : 'neutral'}
                  role="status"
                  icon={missing === 0 ? <DoneIcon /> : <WarningIcon active />}
                >
                  {missing === 0 ? words.allReady : words.missing(missing)}
                </Banner>
              ) : null}
              {check.isFetching ? (
                <span role="status" className="text-xs text-ink-muted">
                  {words.checking}
                </span>
              ) : null}
              <Checklist
                label={words.stepsLabel}
                suggestedId={firstStepToDo(steps)}
                {...openedSteps}
                steps={steps.map((step) => ({
                  id: step.id,
                  title: words.stepNames[step.id],
                  state: step.state,
                  content: contentOf[step.id](),
                }))}
              />
              <NextStep projectId={projectId} />
            </div>
          ) : (
            <div data-tour="setup-check">
              <EmptyState icon={<SetupIcon />} title={words.unavailable} />
            </div>
          )}
          <PermissionPolicySection projectId={projectId} />
          <AdapterSection projectId={projectId} />
        </>
      }
      connections={
        <ConnectionsPanel
          response={connections.data}
          loadFailure={connections.error}
          checking={checkingConnections}
          onCheck={setup.checkConnections}
          onGoToKey={goToKey}
        />
      }
    />
  );
}

export function SetupPage() {
  const project = useRouteProject();
  if (project === null) return <UnknownProject />;
  return <SetupOfProject key={project.id} projectId={project.id} projectName={project.name} />;
}
