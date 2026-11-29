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
import type { SaveSetupKeyBody } from '@crowd-control/protocol';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { retryOnlyWhenTheServiceDidNotAnswer } from '../../lib/apiFailure.ts';
import { formatRelativeTime } from '../../lib/format.ts';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { useNow } from '../../lib/useNow.ts';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { UnknownProject } from '../projects/UnknownProject.tsx';
import { useRouteProject } from '../projects/useRouteProject.ts';
import { TerminalHandoffPanel } from '../terminal/TerminalHandoffPanel.tsx';
import { useTerminalHandoff } from '../terminal/useTerminalHandoff.ts';
import { AdapterSection } from './AdapterSection.tsx';
import { Checklist } from './Checklist.tsx';
import { ConnectionList } from './ConnectionList.tsx';
import { ConnectionsPanel } from './ConnectionsPanel.tsx';
import { type SetupTab, SetupTabs } from './SetupTabs.tsx';
import { IdentityStep } from './steps/IdentityStep.tsx';
import { type AskedKey, KeysStep } from './steps/KeysStep.tsx';
import { NotesStep } from './steps/NotesStep.tsx';
import { ToolsStep } from './steps/ToolsStep.tsx';
import { useOnceAtATime } from './steps/useOnceAtATime.ts';
import { useOpenedSteps } from './useOpenedSteps.ts';

const words = messages.setup;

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
    saveKey: async (name: string, body: SaveSetupKeyBody) => {
      await client.saveSetupKey({ projectId, name, body });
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

type ProjectSetup = ReturnType<typeof useProjectSetup>;
type Report = NonNullable<ProjectSetup['check']['data']>['report'];
type Known = NonNullable<NonNullable<ProjectSetup['details']['data']>['details']>;
type CheckedConnections = NonNullable<ProjectSetup['connections']['data']>['connections'];

interface StepContext {
  projectId: string;
  setup: ProjectSetup;
  report: Report | null;
  known: Known | null;
  handoff: ReturnType<typeof useTerminalHandoff>;
  askedKey: AskedKey | null;
  checkedConnections: CheckedConnections | null;
  goToKey: (name: string) => void;
}

function detailsOr({ known, setup }: StepContext, content: (found: Known) => ReactNode): ReactNode {
  const { details } = setup;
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
}

function toolsContent({ projectId, setup, report, handoff }: StepContext): ReactNode {
  const { check } = setup;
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
    <>
      <ToolsStep
        report={report}
        busy={handoff.busy}
        onRun={(item) => {
          handoff.open({ kind: 'setup_fix', projectId, item });
        }}
      />
      <TerminalHandoffPanel
        handoff={handoff}
        checking={check.isFetching}
        onCheck={() => {
          void check.refetch();
        }}
      />
    </>
  );
}

function proofResult({ setup, checkedConnections, goToKey }: StepContext): ReactNode {
  if (setup.checkingConnections.busy) return <SkeletonRows label={words.proofRunning} rows={3} />;
  if (checkedConnections === null) return null;
  return <ConnectionList connections={checkedConnections} onGoToKey={goToKey} />;
}

function proofContent(context: StepContext): ReactNode {
  const { checkingConnections } = context.setup;
  return (
    <>
      <p className="text-dense text-pretty text-ink-muted">{words.proofIntro}</p>
      {proofResult(context)}
      {checkingConnections.failure === null ? null : (
        <FailureNotice summary={messages.connections.failed} error={checkingConnections.failure} />
      )}
      <Button
        className="self-start"
        disabled={checkingConnections.busy}
        onClick={context.setup.checkConnections}
      >
        {checkingConnections.busy ? words.proofRunning : words.proofRun}
      </Button>
    </>
  );
}

const STEP_CONTENT: Record<SetupStepId, (context: StepContext) => ReactNode> = {
  tools: toolsContent,
  keys: (context) =>
    detailsOr(context, (found) => (
      <KeysStep keys={found.keys} asked={context.askedKey} save={context.setup.saveKey} />
    )),
  identity: (context) =>
    detailsOr(context, (found) => (
      <IdentityStep
        identity={found.identity}
        foundLogin={context.report?.codeHostLogin ?? null}
        save={context.setup.saveIdentity}
      />
    )),
  notes: (context) =>
    detailsOr(context, (found) => (
      <NotesStep notes={found.notes} decide={context.setup.decideNote} />
    )),
  proof: proofContent,
};

interface SetupHeaderProps {
  projectName: string;
  setup: ProjectSetup;
  report: Report | null;
  now: number;
}

function SetupHeader({ projectName, setup, report, now }: SetupHeaderProps) {
  const { check, details } = setup;
  const checkedWhen = report === null ? null : formatRelativeTime(report.checkedAt, now);
  return (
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
}

interface SetupStepsProps {
  context: StepContext;
  steps: ReturnType<typeof setupSteps>;
  openedSteps: ReturnType<typeof useOpenedSteps>;
}

function SetupSteps({ context, steps, openedSteps }: SetupStepsProps) {
  const { check } = context.setup;
  if (!(check.data?.available ?? true)) {
    return (
      <div>
        <EmptyState icon={<SetupIcon />} title={words.unavailable} />
      </div>
    );
  }
  const missing = steps.filter((step) => step.state === 'missing').length;
  const everyStepRead = context.report !== null && context.known !== null;
  return (
    <div className="flex flex-col gap-5">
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
          content: STEP_CONTENT[step.id](context),
        }))}
      />
    </div>
  );
}

function checkedConnectionsOf(
  response: ProjectSetup['connections']['data'],
): CheckedConnections | null {
  return response?.checkedAt == null ? null : response.connections;
}

function useAskedKey(showKeys: () => void) {
  const [askedKey, setAskedKey] = useState<AskedKey | null>(null);
  const goToKey = (name: string) => {
    showKeys();
    setAskedKey((before) => ({ name, times: (before?.times ?? 0) + 1 }));
  };
  return { askedKey, goToKey };
}

function SetupOfProject({ projectId, projectName }: { projectId: string; projectName: string }) {
  const setup = useProjectSetup(projectId);
  const { check, details, connections, checkingConnections } = setup;
  const [tab, setTab] = useState<SetupTab>('steps');
  const openedSteps = useOpenedSteps();
  const { askedKey, goToKey } = useAskedKey(() => {
    setTab('steps');
    openedSteps.onToggle('keys', true);
  });
  const handoff = useTerminalHandoff();
  useDocumentTitle(words.title(projectName));

  const now = useNow() ?? check.dataUpdatedAt;
  const report = check.data?.report ?? null;
  const known = details.data?.details ?? null;
  const checkedConnections = checkedConnectionsOf(connections.data);
  const steps = setupSteps({ report, details: known, connections: checkedConnections });
  const context: StepContext = {
    projectId,
    setup,
    report,
    known,
    handoff,
    askedKey,
    checkedConnections,
    goToKey,
  };

  return (
    <SetupTabs
      tab={tab}
      onTabChange={setTab}
      header={<SetupHeader projectName={projectName} setup={setup} report={report} now={now} />}
      steps={
        <>
          <SetupSteps context={context} steps={steps} openedSteps={openedSteps} />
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
