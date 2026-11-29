import { homedir } from 'node:os';
import * as vscode from 'vscode';
import { dataFolderOf } from '../service/data-folder.ts';
import { openWebSocket } from '../service/event-socket.ts';
import { locateService, processIsAlive } from '../service/locate.ts';
import { fetchWorkspace, messageOf } from '../service/service-client.ts';
import type { AccountActionItem } from '../accounts/account-actions.ts';
import { startService } from '../service/starter.ts';
import { machineView, startPlanOf } from '../service/start-plan.ts';
import { claimStart, releaseStart } from '../service/start-lock.ts';
import { createSupervisor, type Snapshot } from '../service/supervisor.ts';
import type { WorkspaceState } from '@crowd-control/core';
import type { EventEnvelope } from '@crowd-control/protocol';
import { addressWhenConnected, type ServiceActions, serviceActions } from '../service/actions.ts';
import { screenOf, serviceReport } from '../views/status.ts';
import { accountPickItems, projectOfFolders, projectsOfFolders } from '../views/usage.ts';
import type { ViewNode } from '../views/view-node.ts';
import {
  GO_TO_TERMINAL_COMMAND,
  NodeTree,
  OPEN_PENDING_COMMAND,
  OPEN_SCREEN_COMMAND,
} from './node-tree.ts';
import { startScreenPanels } from './screen-panels.ts';
import { startTerminalOpenings } from './terminal-openings.ts';
import { loopWaitsForPerson, openLoopQuestions } from '@crowd-control/core';
import type { Screen } from '../screens/screens.ts';
import { missingInSetup } from '../screens/setup-needs.ts';
import { loopsRefreshKey, type ProjectLoops } from '../views/loops.ts';
import { focusTerminalOf } from './terminal-focus.ts';
import { startDictation } from './dictation.ts';
import { startAssistantCommands } from './assistant-commands.ts';
import { startAssistantFace } from './assistant-face.ts';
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

const SECTION = 'crowdControl';
const PACKAGED_REPOSITORY = process.env.CROWD_CONTROL_PACKAGED_REPOSITORY ?? null;
const CLOCK_TICK_MS = 1000 * 30; // 30 s
const STATUS_PRIORITY = 100;
const LOOPS_REFRESH_MS = 1000 * 60; // 1 min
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
const USAGE_PRIORITY = 99;

const TALK_THROUGH_ASSISTANT_COMMAND = 'crowdControl.talkThroughAssistant';
const TALKING_THROUGH_ASSISTANT = (session: string) =>
  `A voz do assistente agora está na sessão ${session}.`;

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
  const loopsTree = new NodeTree('crowdControl.loops');
  let loops: ProjectLoops[] | null = null;
  let setupNeeds: Record<string, number> = {};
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

  let renderAssistant: () => void = () => undefined;
  let followAssistant: (event: EventEnvelope) => void = () => undefined;
  const render = (snapshot: Snapshot) => {
    renderAssistant();
    const screen = screenOf({
      snapshot,
      clock: { now: new Date() },
      log,
      folders: workspaceFolders(),
      setupNeeds,
      loops,
    });
    statusBar.text = screen.statusBar.text;
    statusBar.tooltip = screen.statusBar.tooltip;
    statusBar.accessibilityInformation = { label: screen.statusBar.accessibleLabel };
    statusBar.backgroundColor = screen.statusBar.alarming
      ? new vscode.ThemeColor('statusBarItem.warningBackground')
      : undefined;
    needsYou.show(screen.needsYou);
    sessions.show(screen.sessions);
    loopsTree.show(screen.loops);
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
    startPlan: () =>
      startPlanOf({
        commandSetting: settings().get<string>('serviceCommand') ?? '',
        repositorySetting: settings().get<string>('repository') ?? '',
        packagedRepository: PACKAGED_REPOSITORY,
        extensionPath: context.extensionPath,
        machine: machineView(process.env),
      }),
    claimStart: (folder) =>
      claimStart(folder, { pid: process.pid, now: () => new Date(), isAlive: processIsAlive }),
    releaseStart: (folder) => {
      releaseStart(folder, process.pid);
    },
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
    onEvent: (event) => {
      if (event.type === 'loop.changed') refreshLoops();
      followAssistant(event);
    },
    onChange: (snapshot) => {
      alerts.observe(lastWorkspace, snapshot.workspace);
      moves.observe(lastWorkspace, snapshot.workspace);
      lastWorkspace = snapshot.workspace;
      applyEnvironment(snapshot.workspace);
      registerFolders();
      followLoopsAndSetup(snapshot);
      render(snapshot);
    },
  });

  let loopsKey = '';
  let setupKey = '';
  const connected = () => addressWhenConnected(supervisor.snapshot().connection) !== null;
  const refreshLoops = () => {
    if (!connected()) return;
    void withService(async (actions) => {
      const workspace = supervisor.snapshot().workspace;
      if (workspace === null) return;
      loops = await Promise.all(
        Object.values(workspace.projects).map(async (project) => {
          const listing = await actions.loops(project.id).catch(() => null);
          const found = listing?.available ? listing.loops : [];
          const waiting = found.filter((loop) => loopWaitsForPerson(loop, new Date()));
          const asked = await Promise.all(
            waiting.map(async (loop) => {
              const ledger = await actions.ledger(project.id, loop.scope).catch(() => null);
              return [loop.scope, ledger ? openLoopQuestions(ledger) : []] as const;
            }),
          );
          return { project, loops: found, questions: Object.fromEntries(asked) };
        }),
      );
      render(supervisor.snapshot());
    });
  };
  const refreshSetup = () => {
    if (!connected()) return;
    void withService(async (actions) => {
      const workspace = supervisor.snapshot().workspace;
      if (workspace === null) return;
      const mine = projectsOfFolders(workspace.projects, workspaceFolders());
      const checked = await Promise.all(
        mine.map(async (projectId) => {
          const response = await actions.checkSetup(projectId).catch(() => null);
          return [projectId, response === null ? 0 : missingInSetup(response)] as const;
        }),
      );
      setupNeeds = Object.fromEntries(checked);
      render(supervisor.snapshot());
    });
  };
  const followLoopsAndSetup = (snapshot: Snapshot) => {
    if (snapshot.connection.kind !== 'connected' || snapshot.workspace === null) return;
    const nextLoopsKey = loopsRefreshKey(snapshot.workspace);
    if (nextLoopsKey !== loopsKey) {
      loopsKey = nextLoopsKey;
      refreshLoops();
    }
    const nextSetupKey = JSON.stringify(
      projectsOfFolders(snapshot.workspace.projects, workspaceFolders()),
    );
    if (nextSetupKey !== setupKey) {
      setupKey = nextSetupKey;
      refreshSetup();
    }
  };
  const loopsTimer = setInterval(refreshLoops, LOOPS_REFRESH_MS);

  const goToTerminal = (terminalId: string) =>
    focusTerminalOf({ terminalId, workspace: supervisor.snapshot().workspace, log });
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
    const environment = terminalEnvironmentFor({
      workspace,
      projectId: projectOfFolders(workspace.projects, workspaceFolders()),
      now: new Date(),
    });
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

  const openings = startTerminalOpenings({ withService, log });
  const panels = startScreenPanels({
    address: () => addressWhenConnected(supervisor.snapshot().connection),
    openTerminal: openings.open,
    onClosed: () => {
      refreshLoops();
      refreshSetup();
    },
    log,
  });
  const projectNameOf = (screen: Screen): string | null => {
    if (!('projectId' in screen)) return null;
    return supervisor.snapshot().workspace?.projects[screen.projectId]?.name ?? null;
  };
  const openScreen = (screen: Screen) => {
    panels.open(screen, projectNameOf(screen));
  };
  const chooseProject = async (): Promise<string | null> => {
    const workspace = supervisor.snapshot().workspace;
    if (workspace === null) {
      void vscode.window.showWarningMessage('Sem conexão com o serviço do Crowd Control.');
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
  };

  const clock = setInterval(() => {
    render(supervisor.snapshot());
  }, CLOCK_TICK_MS);
  const assistant = startAssistantFace({
    address: () => addressWhenConnected(supervisor.snapshot().connection),
    workspace: () => supervisor.snapshot().workspace,
    withService,
    openings,
    windowId: presence.windowId,
    log,
  });
  const dictation = startDictation({
    workspace: () => supervisor.snapshot().workspace,
    trees: [needsYou, sessions],
    withService,
    log,
  });
  const assistantCommands = startAssistantCommands({
    presence,
    workspace: () => supervisor.snapshot().workspace,
    openings,
    withService,
    log,
  });
  renderAssistant = () => {
    assistant.render();
    dictation.render();
  };
  followAssistant = (event) => {
    assistant.onEvent(event);
    dictation.onEvent(event);
    assistantCommands.onEvent(event);
  };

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
    loopsTree,
    dictation,
    assistant,
    { dispose: panels.dispose },
    { dispose: openings.dispose },
    {
      dispose: () => {
        clearInterval(loopsTimer);
      },
    },
    { dispose: supervisor.dispose },
    vscode.commands.registerCommand('crowdControl.showAccounts', async () => {
      const workspace = supervisor.snapshot().workspace;
      if (workspace === null) {
        void vscode.window.showWarningMessage('Sem conexão com o serviço do Crowd Control.');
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
      if (chosen?.action === 'open_screen') panels.open({ kind: 'accounts' }, null);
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
    vscode.commands.registerCommand(OPEN_SCREEN_COMMAND, (screen: Screen) => {
      openScreen(screen);
    }),
    ...PROJECT_SCREENS.map(([command, kind]) =>
      vscode.commands.registerCommand(command, async () => {
        const projectId = await chooseProject();
        if (projectId !== null) openScreen({ kind, projectId });
      }),
    ),
    ...MACHINE_SCREENS.map(([command, kind]) =>
      vscode.commands.registerCommand(command, () => {
        openScreen({ kind });
      }),
    ),
    vscode.commands.registerCommand('crowdControl.refreshLoops', () => {
      refreshLoops();
      refreshSetup();
    }),
    vscode.commands.registerCommand('crowdControl.refresh', () => {
      refreshLoops();
      refreshSetup();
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
