import type { WorkspaceState } from '@crowd-control/core';
import type { Account } from '@crowd-control/protocol';
import * as vscode from 'vscode';
import {
  type AccountActionItem,
  accountActions,
  orderWithFirst,
  switchingSentence,
  switchingToggled,
} from '../accounts/account-actions.ts';
import { FEATURE_COMMANDS, featureNotice } from '../features/feature-switches.ts';
import type { Screen } from '../screens/screens.ts';
import { serviceReport } from '../views/status.ts';
import { accountPickItems, projectOfFolders, projectsOfFolders } from '../views/usage.ts';
import type { ViewNode } from '../views/view-node.ts';
import {
  type Hub,
  NO_SERVICE,
  refreshProjectChecks,
  registerFolders,
  workspaceFolders,
} from './extension-hub.ts';
import { GO_TO_TERMINAL_COMMAND, OPEN_PENDING_COMMAND, OPEN_SCREEN_COMMAND } from './node-tree.ts';
import type { ScreenPanels } from './screen-panels.ts';

export const SECTION = 'crowdControl';
const PROJECT_SCREENS = [
  ['crowdControl.openLoops', 'loops'],
  ['crowdControl.openProjectSetup', 'project_setup'],
  ['crowdControl.openAdapter', 'adapter'],
] as const;
const MACHINE_SCREENS = [
  ['crowdControl.openMachine', 'machine'],
  ['crowdControl.openAccounts', 'accounts'],
  ['crowdControl.openSettings', 'settings'],
  ['crowdControl.openObservation', 'observation'],
] as const;

const TALK_THROUGH_ASSISTANT_COMMAND = 'crowdControl.talkThroughAssistant';
const TALKING_THROUGH_ASSISTANT = (session: string) =>
  `A voz do assistente agora está na sessão ${session}.`;

function terminalIdOf(target: string | ViewNode): string | null {
  if (typeof target === 'string') return target;
  return target.action?.kind === 'go_to_terminal' ? target.action.terminalId : null;
}

async function actOnAccount(
  hub: Hub,
  choice: { workspace: WorkspaceState; account: Account; chosen: AccountActionItem | undefined },
): Promise<void> {
  const { workspace, account, chosen } = choice;
  if (chosen?.action === 'use_first') {
    await hub.withService((actions) =>
      actions.orderAccounts(orderWithFirst(workspace.accountOrder, account.id)),
    );
  }
  if (chosen?.action === 'enable' || chosen?.action === 'disable') {
    await hub.withService((actions) =>
      actions.setAccountEnabled(account.id, chosen.action === 'enable'),
    );
  }
}

async function showAccounts(hub: Hub, panels: ScreenPanels): Promise<void> {
  const workspace = hub.supervisor.snapshot().workspace;
  if (workspace === null) {
    void vscode.window.showWarningMessage(NO_SERVICE);
    return;
  }
  const items = accountPickItems(workspace, {
    clock: { now: new Date() },
    projectId: projectOfFolders(workspace.projects, workspaceFolders()),
  });
  const picked = await vscode.window.showQuickPick(items, {
    title: 'Contas do Claude',
    placeHolder: 'O consumo de cada conta, na ordem de uso',
  });
  const account = picked ? workspace.accounts[picked.accountId] : undefined;
  if (!account) return;
  const chosen = await vscode.window.showQuickPick<AccountActionItem>(
    accountActions(account, workspace),
    { title: picked?.label, placeHolder: 'O que fazer com esta conta' },
  );
  await actOnAccount(hub, { workspace, account, chosen });
  if (chosen?.action === 'open_screen') panels.open({ kind: 'accounts' }, null);
}

export function accountCommands(hub: Hub, panels: ScreenPanels): vscode.Disposable[] {
  return [
    vscode.commands.registerCommand('crowdControl.showAccounts', () => showAccounts(hub, panels)),
    vscode.commands.registerCommand('crowdControl.toggleAccountSwitching', async () => {
      const workspace = hub.supervisor.snapshot().workspace;
      if (workspace === null) return;
      const next = switchingToggled(workspace.settings);
      await hub.withService((actions) => actions.setSwitching(next));
      void vscode.window.showInformationMessage(
        switchingSentence({ ...workspace.settings, accountSwitching: next }),
      );
    }),
  ];
}

export function featureCommands(hub: Hub): vscode.Disposable[] {
  return FEATURE_COMMANDS.map(({ id, feature, on }) =>
    vscode.commands.registerCommand(id, () =>
      hub.withService(async (actions) => {
        await actions.setFeature(feature, on);
        void vscode.window.showInformationMessage(featureNotice(feature, on));
      }),
    ),
  );
}

export function nodeCommands(
  hub: Hub,
  goToTerminal: (terminalId: string) => Promise<void>,
): vscode.Disposable[] {
  const { withService } = hub;
  return [
    vscode.commands.registerCommand('crowdControl.toggleAlerts', () =>
      withService((actions) =>
        actions.setAlerts(!(hub.supervisor.snapshot().workspace?.settings.alertsEnabled ?? true)),
      ),
    ),
    vscode.commands.registerCommand('crowdControl.turnAlertsOff', () =>
      withService((actions) => actions.setAlerts(false)),
    ),
    vscode.commands.registerCommand('crowdControl.turnAlertsOn', () =>
      withService((actions) => actions.setAlerts(true)),
    ),
    vscode.commands.registerCommand('crowdControl.dismiss', (node: ViewNode) =>
      withService((actions) =>
        node.waitingKey === undefined ? Promise.resolve() : actions.dismiss(node.waitingKey),
      ),
    ),
    vscode.commands.registerCommand('crowdControl.restore', (node: ViewNode) =>
      withService((actions) =>
        node.waitingKey === undefined ? Promise.resolve() : actions.restore(node.waitingKey),
      ),
    ),
    vscode.commands.registerCommand(TALK_THROUGH_ASSISTANT_COMMAND, (node: ViewNode) =>
      withService(async (actions) => {
        if (node.assistantTarget === undefined) return;
        await actions.talkThroughAssistant(node.assistantTarget.sessionId);
        void vscode.window.showInformationMessage(TALKING_THROUGH_ASSISTANT(node.label));
      }),
    ),
    vscode.commands.registerCommand(OPEN_PENDING_COMMAND, (url: string) =>
      vscode.env.openExternal(vscode.Uri.parse(url)),
    ),
    vscode.commands.registerCommand(GO_TO_TERMINAL_COMMAND, async (target: string | ViewNode) => {
      const terminalId = terminalIdOf(target);
      if (terminalId !== null) await goToTerminal(terminalId);
    }),
  ];
}

async function chooseProject(hub: Hub): Promise<string | null> {
  const workspace = hub.supervisor.snapshot().workspace;
  if (workspace === null) {
    void vscode.window.showWarningMessage(NO_SERVICE);
    return null;
  }
  const mine = projectsOfFolders(workspace.projects, workspaceFolders());
  if (mine.length === 1) return mine[0] ?? null;
  const picked = await vscode.window.showQuickPick(
    Object.values(workspace.projects).map((project) => ({
      label: project.name,
      description: project.path,
      projectId: project.id,
    })),
    { title: 'Qual projeto?' },
  );
  return picked?.projectId ?? null;
}

export function screenCommands(hub: Hub, panels: ScreenPanels): vscode.Disposable[] {
  const openScreen = (screen: Screen) => {
    const projectName =
      'projectId' in screen
        ? (hub.supervisor.snapshot().workspace?.projects[screen.projectId]?.name ?? null)
        : null;
    panels.open(screen, projectName);
  };
  return [
    vscode.commands.registerCommand(OPEN_SCREEN_COMMAND, (screen: Screen) => {
      openScreen(screen);
    }),
    ...PROJECT_SCREENS.map(([command, kind]) =>
      vscode.commands.registerCommand(command, async () => {
        const projectId = await chooseProject(hub);
        if (projectId !== null) openScreen({ kind, projectId });
      }),
    ),
    ...MACHINE_SCREENS.map(([command, kind]) =>
      vscode.commands.registerCommand(command, () => {
        openScreen({ kind });
      }),
    ),
  ];
}

export function serviceCommands(hub: Hub): vscode.Disposable[] {
  const { supervisor, log } = hub;
  return [
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      registerFolders(hub);
    }),
    vscode.commands.registerCommand('crowdControl.refreshLoops', () => {
      refreshProjectChecks(hub);
    }),
    vscode.commands.registerCommand('crowdControl.refresh', () => {
      refreshProjectChecks(hub);
      supervisor.refresh();
    }),
    vscode.commands.registerCommand('crowdControl.showService', () => {
      const lines = serviceReport(supervisor.snapshot().connection, { now: new Date() });
      log.info(lines.join('\n'));
      log.show(true);
    }),
    vscode.workspace.onDidChangeConfiguration((change) => {
      if (change.affectsConfiguration(SECTION)) supervisor.refresh();
    }),
  ];
}
