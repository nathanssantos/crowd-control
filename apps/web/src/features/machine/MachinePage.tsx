import { accountsInOrder, type SetupStepState } from '@crowd-control/core';
import type { Account, MachineCheck } from '@crowd-control/protocol';
import { Button, Checkbox, RefreshIcon, SkeletonRows } from '@crowd-control/ui';
import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useMemo, useState } from 'react';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { retryOnlyWhenTheServiceDidNotAnswer } from '../../lib/apiFailure.ts';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { projectsInOrder } from '../../lib/workspaceViews.ts';
import { messages } from '../../messages.ts';
import { useApiClient, usePanelStore } from '../../panelContext.ts';
import { TestAlertButton } from '../settings/TestAlertButton.tsx';
import { useSaveSettings } from '../settings/useSaveSettings.ts';
import { Checklist, type ChecklistStep } from '../setup/Checklist.tsx';
import { type SetupTab, SetupTabs } from '../setup/SetupTabs.tsx';
import { useTerminalDesk } from '../setup/terminal/useTerminalDesk.ts';
import { useOpenedSteps } from '../setup/useOpenedSteps.ts';
import { useShellActions } from '../shell/shellActions.ts';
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

function AlertsStep() {
  const enabled = usePanelStore((state) => state.workspace.settings.alertsEnabled);
  const settings = useSaveSettings();
  return (
    <>
      <Checkbox
        label={messages.settings.alertsToggle}
        description={messages.settings.alertsToggleDescription}
        checked={enabled}
        disabled={settings.saving}
        onCheckedChange={(alertsEnabled) => {
          settings.save({ alertsEnabled });
        }}
      />
      <TestAlertButton />
      {settings.failed ? (
        <FailureNotice summary={messages.settings.saveFailed} error={settings.error} />
      ) : null}
    </>
  );
}

export function MachinePage() {
  const client = useApiClient();
  const workspace = usePanelStore((state) => state.workspace);
  const accounts = useMemo(() => accountsInOrder(workspace), [workspace]);
  const projects = useMemo(() => projectsInOrder(workspace), [workspace]);
  const { openAccounts } = useShellActions();
  const [tab, setTab] = useState<SetupTab>('steps');
  const openedSteps = useOpenedSteps();
  const check = useQuery({
    queryKey: ['machine-check'],
    queryFn: () => client.checkMachine(),
    retry: retryOnlyWhenTheServiceDidNotAnswer,
    staleTime: Infinity,
    gcTime: 0,
  });
  const desk = useTerminalDesk((purpose) => {
    if (purpose.kind === 'account_login') {
      client.checkAccount(purpose.accountId).catch(() => undefined);
    }
    void check.refetch();
  });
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
            canSignIn={!desk.busy}
            onSignIn={(accountId) => {
              setTab('terminal');
              desk.open({ kind: 'account_login', accountId });
            }}
          />
          <Button
            className="self-start"
            size="sm"
            onClick={() => {
              openAccounts();
            }}
          >
            {words.moreAccounts}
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
      id: 'alerts',
      title: words.stepNames.alerts,
      state: workspace.settings.alertsEnabled ? 'ready' : 'optional',
      content: <AlertsStep />,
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
    <SetupTabs
      tab={tab}
      onTabChange={setTab}
      desk={desk}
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
