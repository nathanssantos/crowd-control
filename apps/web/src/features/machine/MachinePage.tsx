import { accountsInOrder, type SetupStepState } from '@crowd-control/core';
import type { Account, MachineCheck } from '@crowd-control/protocol';
import { Button, RefreshIcon, SkeletonRows } from '@crowd-control/ui';
import { useQuery } from '@tanstack/react-query';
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
  useDocumentTitle(words.title);

  const machine = check.data;
  const afterCheck = (content: (found: MachineCheck) => ReactNode): ReactNode => {
    if (machine !== undefined) return content(machine);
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
  };

  const steps: ChecklistStep[] = [
    {
      id: 'claude',
      title: words.stepNames.claude,
      state: machine === undefined ? 'unknown' : claudeState(machine, accounts),
      content: afterCheck((found) => (
        <>
          <ClaudeStep
            claudeCode={found.claudeCode}
            accounts={accounts}
            canSignIn={!handoff.busy}
            onSignIn={(accountId) => {
              handoff.open({ kind: 'account_login', accountId });
            }}
          />
          <TerminalHandoffPanel
            handoff={handoff}
            checking={checkingAfter.busy}
            onCheck={checkAfterTerminal}
          />
          {checkingAfter.failure === null ? null : (
            <FailureNotice summary={words.checkAccountFailed} error={checkingAfter.failure} />
          )}
          <Button asChild className="self-start" size="sm">
            <Link to={ACCOUNTS_PATH}>{words.moreAccounts}</Link>
          </Button>
        </>
      )),
    },
    {
      id: 'projects',
      title: words.stepNames.projects,
      state: projects.length > 0 ? 'ready' : 'missing',
      content: afterCheck((found) => (
        <ProjectsStep
          check={found}
          projects={projects}
          onFolderChosen={() => {
            void check.refetch();
          }}
        />
      )),
    },
    {
      id: 'python',
      title: words.stepNames.python,
      state: machine === undefined ? 'unknown' : pythonState(machine.python),
      content: afterCheck((found) => (
        <PythonStep
          python={found.python}
          onChosen={async () => {
            await check.refetch();
          }}
        />
      )),
    },
  ];
  const suggested =
    steps.find((step) => step.state === 'missing') ??
    steps.find((step) => step.state === 'unknown');

  return (
    <SetupColumn
      header={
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
      }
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
