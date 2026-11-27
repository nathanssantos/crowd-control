import { homedir } from 'node:os';
import * as vscode from 'vscode';
import { dataFolderOf } from '../service/data-folder.ts';
import { openWebSocket } from '../service/event-socket.ts';
import { locateService, processIsAlive } from '../service/locate.ts';
import { fetchWorkspace, messageOf } from '../service/service-client.ts';
import type { AccountActionItem } from '../accounts/account-actions.ts';
import { serviceCommandOf, startService } from '../service/starter.ts';
import { createSupervisor, type Snapshot } from '../service/supervisor.ts';
import type { WorkspaceState } from '@crowd-control/core';
import { addressWhenConnected, type ServiceActions, serviceActions } from '../service/actions.ts';
import { screenOf, serviceReport } from '../views/status.ts';
import { accountPickItems, projectOfFolders } from '../views/usage.ts';
import type { ViewNode } from '../views/view-node.ts';
import { GO_TO_TERMINAL_COMMAND, NodeTree, OPEN_PENDING_COMMAND } from './node-tree.ts';
import { focusTerminalOf } from './terminal-focus.ts';
import { startWindowAlerts } from './window-alerts.ts';
import { startWindowPresence } from './window-presence.ts';
import { startAccountMoves } from './account-moves.ts';
import {
  accountActions,
  foldersToRegister,
  orderWithFirst,
  switchingSentence,
  switchingToggled,
} from '../accounts/account-actions.ts';
import {
  CONFIG_FOLDER_VARIABLE,
  environmentDescription,
  terminalEnvironmentFor,
} from '../accounts/terminal-account.ts';
import { originOf } from '../service/service-client.ts';

const SECTION = 'crowdControl';
const CLOCK_TICK_MS = 1000 * 30; // 30 s
const STATUS_PRIORITY = 100;
const USAGE_PRIORITY = 99;

function workspaceFolders(): string[] {
  return (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath);
}

function terminalIdOf(target: string | ViewNode): string | null {
  if (typeof target === 'string') return target;
  return target.action?.kind === 'go_to_terminal' ? target.action.terminalId : null;
}

export function activate(context: vscode.ExtensionContext): void {
  const log = vscode.window.createOutputChannel('Crowd Control', { log: true });
  context.subscriptions.push(log);
  try {
    wire(context, log);
  } catch (error) {
    log.error(`A extensão não começou: ${messageOf(error)}`);
  }
}

export function deactivate(): void {
  return undefined;
}

function wire(context: vscode.ExtensionContext, log: vscode.LogOutputChannel): void {
  const settings = () => vscode.workspace.getConfiguration(SECTION);
  const needsYou = new NodeTree('crowdControl.needsYou');
  const sessions = new NodeTree('crowdControl.sessions');
  const statusBar = vscode.window.createStatusBarItem(
    'crowdControl.status',
    vscode.StatusBarAlignment.Left,
    STATUS_PRIORITY,
  );
  statusBar.name = 'Crowd Control';
  statusBar.command = 'crowdControl.showService';
  statusBar.show();
  const usageBar = vscode.window.createStatusBarItem(
    'crowdControl.usage',
    vscode.StatusBarAlignment.Left,
    USAGE_PRIORITY,
  );
  usageBar.name = 'Crowd Control: consumo';
  usageBar.command = 'crowdControl.showAccounts';

  const render = (snapshot: Snapshot) => {
    const screen = screenOf({
      snapshot,
      clock: { now: new Date() },
      log,
      folders: workspaceFolders(),
    });
    statusBar.text = screen.statusBar.text;
    statusBar.tooltip = screen.statusBar.tooltip;
    statusBar.accessibilityInformation = { label: screen.statusBar.accessibleLabel };
    statusBar.backgroundColor = screen.statusBar.alarming
      ? new vscode.ThemeColor('statusBarItem.warningBackground')
      : undefined;
    needsYou.show(screen.needsYou);
    sessions.show(screen.sessions);
    if (screen.usageBar === null) {
      usageBar.hide();
    } else {
      usageBar.text = screen.usageBar.text;
      usageBar.tooltip = screen.usageBar.tooltip;
      usageBar.accessibilityInformation = { label: screen.usageBar.accessibleLabel };
      usageBar.show();
    }
  };

  let lastWorkspace: WorkspaceState | null = null;
  const dataFolder = () =>
    dataFolderOf({
      environment: process.env,
      setting: settings().get<string>('home') ?? '',
      homeDirectory: homedir(),
    });

  const supervisor = createSupervisor({
    folder: dataFolder,
    serviceCommand: () =>
      serviceCommandOf(settings().get<string>('serviceCommand') ?? '', context.extensionPath),
    environment: process.env,
    locate: (folder) => locateService(folder, { isAlive: processIsAlive, fetcher: fetch }),
    start: (request) => startService(request),
    fetchWorkspace: (address) => fetchWorkspace(address, fetch),
    openSocket: openWebSocket,
    now: () => new Date(),
    later: (delayMs, task) => {
      const timer = setTimeout(task, delayMs);
      return () => {
        clearTimeout(timer);
      };
    },
    sleep: (delayMs) =>
      new Promise((resolve) => {
        setTimeout(resolve, delayMs);
      }),
    log,
    onChange: (snapshot) => {
      alerts.observe(lastWorkspace, snapshot.workspace);
      moves.observe(lastWorkspace, snapshot.workspace);
      lastWorkspace = snapshot.workspace;
      applyEnvironment(snapshot.workspace);
      registerFolders();
      render(snapshot);
    },
  });

  const goToTerminal = (terminalId: string) =>
    focusTerminalOf(terminalId, supervisor.snapshot().workspace, log);
  const presence = startWindowPresence({ dataFolder, log });
  const alerts = startWindowAlerts({ presence, log, goToTerminal });
  const moves = startAccountMoves({
    presence,
    log,
    workspaceNow: () => supervisor.snapshot().workspace,
    withService: (act) => withService(act),
  });

  let appliedEnvironment = '';
  const applyEnvironment = (workspace: WorkspaceState | null) => {
    if (workspace === null) return;
    const environment = terminalEnvironmentFor(
      workspace,
      projectOfFolders(workspace.projects, workspaceFolders()),
      new Date(),
    );
    const signature = JSON.stringify(environment);
    if (signature === appliedEnvironment) return;
    appliedEnvironment = signature;
    const collection = context.environmentVariableCollection;
    if (environment.kind === 'set') collection.replace(CONFIG_FOLDER_VARIABLE, environment.folder);
    if (environment.kind === 'remove') collection.delete(CONFIG_FOLDER_VARIABLE);
    collection.description = environmentDescription(environment) ?? undefined;
    log.info(`Terminais novos: ${environment.kind}.`);
  };

  const registering = new Set<string>();
  const registerFolders = () => {
    const snapshot = supervisor.snapshot();
    if (snapshot.connection.kind !== 'connected' || snapshot.workspace === null) return;
    for (const folder of foldersToRegister(workspaceFolders(), snapshot.workspace.projects)) {
      if (registering.has(folder.path)) continue;
      registering.add(folder.path);
      void withService((actions) => actions.registerProject(folder.path, folder.name)).finally(() =>
        registering.delete(folder.path),
      );
    }
  };

  const withService = async (act: (actions: ServiceActions) => Promise<void>) => {
    const address = addressWhenConnected(supervisor.snapshot().connection);
    if (address === null) {
      void vscode.window.showWarningMessage('Sem conexão com o serviço do Crowd Control.');
      return;
    }
    try {
      await act(serviceActions(address, fetch));
    } catch (error) {
      void vscode.window.showErrorMessage(`O serviço recusou o pedido: ${messageOf(error)}`);
    }
  };

  const clock = setInterval(() => {
    render(supervisor.snapshot());
  }, CLOCK_TICK_MS);

  context.subscriptions.push(
    needsYou,
    sessions,
    statusBar,
    {
      dispose: () => {
        clearInterval(clock);
      },
    },
    usageBar,
    { dispose: presence.dispose },
    { dispose: supervisor.dispose },
    vscode.commands.registerCommand('crowdControl.showAccounts', async () => {
      const workspace = supervisor.snapshot().workspace;
      if (workspace === null) {
        void vscode.window.showWarningMessage('Sem conexão com o serviço do Crowd Control.');
        return;
      }
      const items = accountPickItems(
        workspace,
        { now: new Date() },
        projectOfFolders(workspace.projects, workspaceFolders()),
      );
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
      if (chosen?.action === 'use_first') {
        await withService((actions) =>
          actions.orderAccounts(orderWithFirst(workspace.accountOrder, account.id)),
        );
      }
      if (chosen?.action === 'enable' || chosen?.action === 'disable') {
        await withService((actions) =>
          actions.setAccountEnabled(account.id, chosen.action === 'enable'),
        );
      }
      if (chosen?.action === 'open_screen') {
        const connection = supervisor.snapshot().connection;
        if (connection.kind === 'connected') {
          await vscode.env.openExternal(
            vscode.Uri.parse(`${originOf(connection.service.address.port)}/accounts`),
          );
        }
      }
    }),
    vscode.commands.registerCommand('crowdControl.toggleAccountSwitching', async () => {
      const workspace = supervisor.snapshot().workspace;
      if (workspace === null) return;
      const next = switchingToggled(workspace.settings);
      await withService((actions) => actions.setSwitching(next));
      void vscode.window.showInformationMessage(
        switchingSentence({ ...workspace.settings, accountSwitching: next }),
      );
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      registerFolders();
    }),
    vscode.commands.registerCommand('crowdControl.toggleAlerts', () =>
      withService((actions) =>
        actions.setAlerts(!(supervisor.snapshot().workspace?.settings.alertsEnabled ?? true)),
      ),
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
    vscode.commands.registerCommand(OPEN_PENDING_COMMAND, (url: string) =>
      vscode.env.openExternal(vscode.Uri.parse(url)),
    ),
    vscode.commands.registerCommand(GO_TO_TERMINAL_COMMAND, async (target: string | ViewNode) => {
      const terminalId = terminalIdOf(target);
      if (terminalId !== null) await goToTerminal(terminalId);
    }),
    vscode.commands.registerCommand('crowdControl.refresh', () => {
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
  );

  render(supervisor.snapshot());
  supervisor.start();
}
