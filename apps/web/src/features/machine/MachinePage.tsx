import { accountsInOrder, type SetupStepState } from '@crowd-control/core';
import type { Account, MachineCheck, Project } from '@crowd-control/protocol';
import { Button, RefreshIcon, SkeletonRows } from '@crowd-control/ui';
import { type UseQueryResult, useQuery } from '@tanstack/react-query';
import { type ReactNode, useMemo } from 'react';
import { Link } from 'react-router';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { retryOnlyWhenTheServiceDidNotAnswer } from '../../lib/apiFailure.ts';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { projectsInOrder } from '../../lib/workspaceViews.ts';
import { messages } from '../../messages.ts';
import { useApiClient, usePanelStore } from '../../panelContext.ts';
import { ACCOUNTS_PATH } from '../../screenPaths.ts';
import { Checklist, type ChecklistStep } from '../setup/Checklist.tsx';
import { SetupColumn } from '../setup/SetupTabs.tsx';
import { useOnceAtATime } from '../setup/steps/useOnceAtATime.ts';
import { useOpenedSteps } from '../setup/useOpenedSteps.ts';
import { TerminalHandoffPanel } from '../terminal/TerminalHandoffPanel.tsx';
import { useTerminalHandoff } from '../terminal/useTerminalHandoff.ts';
import { ClaudeStep } from './ClaudeStep.tsx';
import { ProjectsStep } from './ProjectsStep.tsx';
import { PythonStep } from './PythonStep.tsx';

const words = messages.machine;

function claudeState(check: MachineCheck, accounts: Account[]): SetupStepState {
  if (check.claudeCode.path === null) return 'missing';
  return accounts.some((account) => account.enabled && account.identity !== null)
    ? 'ready'
    : 'missing';
}

function pythonState({ found }: MachineCheck['python']): SetupStepState {
  return found?.supported ? 'ready' : 'missing';
}

type MachineQuery = UseQueryResult<MachineCheck, unknown>;
type Handoff = ReturnType<typeof useTerminalHandoff>;
type OnceAtATime = ReturnType<typeof useOnceAtATime>;

interface AfterCheckProps {
  check: MachineQuery;
  children: (found: MachineCheck) => ReactNode;
}

function AfterCheck({ check, children }: AfterCheckProps) {
  if (check.data !== undefined) return children(check.data);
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
  return <SkeletonRows label={words.checking} rows={3} />;
}

interface ClaudeStepContentProps {
  found: MachineCheck;
  accounts: Account[];
  handoff: Handoff;
  checkingAfter: OnceAtATime;
  onCheck: () => void;
}

function ClaudeStepContent({
  found,
  accounts,
  handoff,
  checkingAfter,
  onCheck,
}: ClaudeStepContentProps) {
  return (
    <>
      <ClaudeStep
        claudeCode={found.claudeCode}
        accounts={accounts}
        canSignIn={!handoff.busy}
        onSignIn={(accountId) => {
          handoff.open({ kind: 'account_login', accountId });
        }}
      />
      <TerminalHandoffPanel handoff={handoff} checking={checkingAfter.busy} onCheck={onCheck} />
      {checkingAfter.failure === null ? null : (
        <FailureNotice summary={words.checkAccountFailed} error={checkingAfter.failure} />
      )}
      <Button asChild className="self-start" size="sm">
        <Link to={ACCOUNTS_PATH}>{words.moreAccounts}</Link>
      </Button>
    </>
  );
}

function useCheckAfterTerminal(check: MachineQuery) {
  const client = useApiClient();
  const handoff = useTerminalHandoff();
  const checkingAfter = useOnceAtATime();
  const checkAfterTerminal = () => {
    const { state } = handoff;
    if (state.kind !== 'sent' && state.kind !== 'shown') return;
    const { purpose } = state;
    checkingAfter.run(async () => {
      if (purpose.kind === 'account_login') await client.checkAccount(purpose.accountId);
      await check.refetch();
    });
  };
  return { handoff, checkingAfter, checkAfterTerminal };
}

interface MachineStepsOptions {
  check: MachineQuery;
  accounts: Account[];
  projects: Project[];
  afterTerminal: ReturnType<typeof useCheckAfterTerminal>;
}

function ProjectsAfterCheck({ check, projects }: { check: MachineQuery; projects: Project[] }) {
  return (
    <AfterCheck check={check}>
      {(found) => (
        <ProjectsStep
          check={found}
          projects={projects}
          onFolderChosen={() => {
            void check.refetch();
          }}
        />
      )}
    </AfterCheck>
  );
}

function PythonAfterCheck({ check }: { check: MachineQuery }) {
  return (
    <AfterCheck check={check}>
      {(found) => (
        <PythonStep
          python={found.python}
          onChosen={async () => {
            await check.refetch();
          }}
        />
      )}
    </AfterCheck>
  );
}

function machineSteps({
  check,
  accounts,
  projects,
  afterTerminal,
}: MachineStepsOptions): ChecklistStep[] {
  const machine = check.data;
  return [
    {
      id: 'claude',
      title: words.stepNames.claude,
      state: machine === undefined ? 'unknown' : claudeState(machine, accounts),
      content: (
        <AfterCheck check={check}>
          {(found) => (
            <ClaudeStepContent
              found={found}
              accounts={accounts}
              handoff={afterTerminal.handoff}
              checkingAfter={afterTerminal.checkingAfter}
              onCheck={afterTerminal.checkAfterTerminal}
            />
          )}
        </AfterCheck>
      ),
    },
    {
      id: 'projects',
      title: words.stepNames.projects,
      state: projects.length > 0 ? 'ready' : 'missing',
      content: <ProjectsAfterCheck check={check} projects={projects} />,
    },
    {
      id: 'python',
      title: words.stepNames.python,
      state: machine === undefined ? 'unknown' : pythonState(machine.python),
      content: <PythonAfterCheck check={check} />,
    },
  ];
}

function MachineHeader({ check }: { check: MachineQuery }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <h1 className="min-w-0 basis-full text-xl font-semibold tracking-title wrap-break-word sm:flex-1 sm:basis-0">
        {words.title}
      </h1>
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
  );
}

export function MachinePage() {
  const client = useApiClient();
  const workspace = usePanelStore((state) => state.workspace);
  const accounts = useMemo(() => accountsInOrder(workspace), [workspace]);
  const projects = useMemo(() => projectsInOrder(workspace), [workspace]);
  const openedSteps = useOpenedSteps();
  const check = useQuery({
    queryKey: ['machine-check'],
    queryFn: () => client.checkMachine(),
    retry: retryOnlyWhenTheServiceDidNotAnswer,
    staleTime: Infinity,
    gcTime: 0,
  });
  const afterTerminal = useCheckAfterTerminal(check);
  useDocumentTitle(words.title);
  const steps = machineSteps({ check, accounts, projects, afterTerminal });
  const suggested =
    steps.find((step) => step.state === 'missing') ??
    steps.find((step) => step.state === 'unknown');

  return (
    <SetupColumn
      header={<MachineHeader check={check} />}
      steps={
        <Checklist
          label={messages.setup.stepsLabel}
          steps={steps}
          suggestedId={suggested?.id ?? null}
          {...openedSteps}
        />
      }
    />
  );
}
