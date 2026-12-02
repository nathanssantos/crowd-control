import { homedir } from 'node:os';
import type { WorkspaceState } from '@crowd-control/core';
import type { EventEnvelope } from '@crowd-control/protocol';
import * as vscode from 'vscode';
import { addressWhenConnected } from '../service/actions.ts';
import { dataFolderOf } from '../service/data-folder.ts';
import { openWebSocket } from '../service/event-socket.ts';
import { locateService, processIsAlive } from '../service/locate.ts';
import { fetchWorkspace, messageOf } from '../service/service-client.ts';
import { startService } from '../service/starter.ts';
import { machineView, startPlanOf } from '../service/start-plan.ts';
import { claimStart, releaseStart } from '../service/start-lock.ts';
import {
  createSupervisor,
  type Snapshot,
  type SupervisorDependencies,
} from '../service/supervisor.ts';
import { emptyInheritedSession, inheritedSessionWarning } from '../terminals/inherited-session.ts';
import { screenOf, type StatusBarView } from '../views/status.ts';
import type { UsageBarView } from '../views/usage.ts';
import { startAccountMoves } from './account-moves.ts';
import { startAssistantCommands } from './assistant-commands.ts';
import { startAssistantFace } from './assistant-face.ts';
import { startDictation } from './dictation.ts';
import { featureContexts, featureOn, pieceSwitch } from '../features/feature-switches.ts';
import {
  accountCommands,
  featureCommands,
  nodeCommands,
  screenCommands,
  SECTION,
  serviceCommands,
} from './extension-commands.ts';
import {
  type ExtensionState,
  followChanges,
  type Hub,
  initialState,
  refreshLoops,
  refreshProjectChecks,
  withServiceOf,
  workspaceFolders,
} from './extension-hub.ts';
import { NodeTree } from './node-tree.ts';
import { startScreenPanels } from './screen-panels.ts';
import { focusTerminalOf } from './terminal-focus.ts';
import { startTerminalOpenings } from './terminal-openings.ts';
import { startWindowAlerts } from './window-alerts.ts';
import { startWindowPresence } from './window-presence.ts';

const PACKAGED_REPOSITORY = process.env.CROWD_CONTROL_PACKAGED_REPOSITORY ?? null;
const CLOCK_TICK_MS = 1000 * 30; // 30 s
const STATUS_PRIORITY = 100;
const LOOPS_REFRESH_MS = 1000 * 60; // 1 min
const USAGE_PRIORITY = 99;

export function activate(context: vscode.ExtensionContext): void {
  const log = vscode.window.createOutputChannel('Crowd Control', { log: true });
  context.subscriptions.push(log);
  try {
    wire(context, log);
  } catch (error) {
    log.error(`A extensão não começou: ${messageOf(error)}`);
  }
}

let leaveTheWindow: (() => Promise<void>) | null = null;

export function deactivate(): Promise<void> | undefined {
  return leaveTheWindow?.();
}

type Settings = () => vscode.WorkspaceConfiguration;

interface Trees {
  needsYou: NodeTree;
  sessions: NodeTree;
  loops: NodeTree;
}

interface ScreenView {
  log: vscode.LogOutputChannel;
  state: ExtensionState;
  trees: Trees;
  statusBar: vscode.StatusBarItem;
  usageBar: vscode.StatusBarItem;
  renderAssistant: () => void;
  faceFolder: () => string | null;
}

interface SupervisorHooks {
  onEvent: (event: EventEnvelope) => void;
  onChange: (snapshot: Snapshot) => void;
}

function createStatusBar(): vscode.StatusBarItem {
  const statusBar = vscode.window.createStatusBarItem(
    'crowdControl.status',
    vscode.StatusBarAlignment.Left,
    STATUS_PRIORITY,
  );
  statusBar.name = 'Crowd Control';
  statusBar.command = 'crowdControl.showService';
  statusBar.show();
  return statusBar;
}

function createUsageBar(): vscode.StatusBarItem {
  const usageBar = vscode.window.createStatusBarItem(
    'crowdControl.usage',
    vscode.StatusBarAlignment.Left,
    USAGE_PRIORITY,
  );
  usageBar.name = 'Crowd Control: consumo';
  usageBar.command = 'crowdControl.showAccounts';
  return usageBar;
}

function showStatusBar(statusBar: vscode.StatusBarItem, shown: StatusBarView): void {
  statusBar.text = shown.text;
  statusBar.tooltip = shown.tooltip;
  statusBar.accessibilityInformation = { label: shown.accessibleLabel };
  statusBar.backgroundColor = shown.alarming
    ? new vscode.ThemeColor('statusBarItem.warningBackground')
    : undefined;
}

function showUsageBar(usageBar: vscode.StatusBarItem, shown: UsageBarView | null): void {
  if (shown === null) {
    usageBar.hide();
    return;
  }
  usageBar.text = shown.text;
  usageBar.tooltip = shown.tooltip;
  usageBar.accessibilityInformation = { label: shown.accessibleLabel };
  usageBar.show();
}

const ALERTS_ON_CONTEXT = 'crowdControl.alertsOn';

function renderScreen(view: ScreenView, snapshot: Snapshot): void {
  view.renderAssistant();
  const screen = screenOf({
    snapshot,
    clock: { now: new Date() },
    log: view.log,
    folders: workspaceFolders(),
    faceFolder: view.faceFolder(),
    setupNeeds: view.state.setupNeeds,
    loops: view.state.loops,
  });
  showStatusBar(view.statusBar, screen.statusBar);
  view.trees.needsYou.show(screen.needsYou);
  view.trees.sessions.show(screen.sessions);
  view.trees.loops.show(screen.loops);
  showUsageBar(view.usageBar, screen.usageBar);
  void vscode.commands.executeCommand('setContext', ALERTS_ON_CONTEXT, screen.alertsEnabled);
  for (const [context, off] of featureContexts(snapshot.workspace)) {
    void vscode.commands.executeCommand('setContext', context, off);
  }
}

function dataFolderFrom(settings: Settings): () => string {
  return () =>
    dataFolderOf({
      environment: process.env,
      setting: settings().get<string>('home') ?? '',
      homeDirectory: homedir(),
    });
}

function later(delayMs: number, task: () => void): () => void {
  const timer = setTimeout(task, delayMs);
  return () => {
    clearTimeout(timer);
  };
}

function sleep(delayMs: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, delayMs);
  });
}

function supervisorDependencies(options: {
  context: vscode.ExtensionContext;
  log: vscode.LogOutputChannel;
  settings: Settings;
  hooks: SupervisorHooks;
}): SupervisorDependencies {
  const { context, log, settings, hooks } = options;
  return {
    folder: dataFolderFrom(settings),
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
    later,
    sleep,
    log,
    onEvent: (event) => {
      hooks.onEvent(event);
    },
    onChange: (snapshot) => {
      hooks.onChange(snapshot);
    },
  };
}

function startWindowPieces(hub: Hub) {
  const { log, supervisor, withService } = hub;
  const goToTerminal = (terminalId: string) =>
    focusTerminalOf({ terminalId, workspace: supervisor.snapshot().workspace, log });
  const presence = startWindowPresence({ dataFolder: dataFolderFrom(settingsOf), log });
  const alerts = startWindowAlerts({ presence, log, goToTerminal });
  const moves = startAccountMoves({
    presence,
    log,
    workspaceNow: () => supervisor.snapshot().workspace,
    withService,
  });
  const openings = startTerminalOpenings({ withService, log });
  const panels = startScreenPanels({
    address: () => addressWhenConnected(supervisor.snapshot().connection),
    openTerminal: openings.open,
    onClosed: () => {
      refreshProjectChecks(hub);
    },
    log,
  });
  return { goToTerminal, presence, alerts, moves, openings, panels };
}

function startAssistantPieces(
  hub: Hub,
  windowPieces: Pick<ReturnType<typeof startWindowPieces>, 'presence' | 'openings'> & {
    trees: Trees;
  },
) {
  const { log, supervisor, withService } = hub;
  const { presence, openings, trees } = windowPieces;
  const workspace = () => supervisor.snapshot().workspace;
  const assistant = startAssistantFace({
    address: () => addressWhenConnected(supervisor.snapshot().connection),
    workspace,
    withService,
    openings,
    presence,
    log,
    screenChanged: () => {
      hub.render(supervisor.snapshot());
    },
  });
  const dictation = startDictation({
    workspace,
    trees: [trees.needsYou, trees.sessions],
    withService,
    log,
  });
  const commands = startAssistantCommands({ presence, workspace, openings, withService, log });
  return {
    disposables: [dictation, assistant],
    faceFolder: assistant.faceFolder,
    leave: assistant.leave,
    render: () => {
      assistant.render();
      dictation.render();
    },
    onEvent: (event: EventEnvelope) => {
      dictation.onEvent(event);
      commands.onEvent(event);
    },
  };
}

interface Disposer {
  dispose: () => void;
}

function every(delayMs: number, task: () => void): Disposer {
  const timer = setInterval(task, delayMs);
  return {
    dispose: () => {
      clearInterval(timer);
    },
  };
}

function settingsOf(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration(SECTION);
}

function createScreenView(log: vscode.LogOutputChannel): ScreenView {
  return {
    log,
    state: initialState(),
    trees: {
      needsYou: new NodeTree('crowdControl.needsYou'),
      sessions: new NodeTree('crowdControl.sessions'),
      loops: new NodeTree('crowdControl.loops'),
    },
    statusBar: createStatusBar(),
    usageBar: createUsageBar(),
    renderAssistant: () => undefined,
    faceFolder: () => null,
  };
}

function createHub(
  context: vscode.ExtensionContext,
  wiring: { view: ScreenView; hooks: SupervisorHooks },
): Hub {
  const { view, hooks } = wiring;
  const { log, state } = view;
  const supervisor = createSupervisor(
    supervisorDependencies({ context, log, settings: settingsOf, hooks }),
  );
  return {
    context,
    log,
    state,
    supervisor,
    withService: withServiceOf(supervisor),
    render: (snapshot) => {
      renderScreen(view, snapshot);
    },
  };
}

function subscribeAll(
  hub: Hub,
  pieces: {
    view: ScreenView;
    timers: Disposer[];
    windowPieces: ReturnType<typeof startWindowPieces>;
    assistant: ReturnType<typeof startAssistantPieces>;
  },
): void {
  const { view, timers, windowPieces, assistant } = pieces;
  hub.context.subscriptions.push(
    view.trees.needsYou,
    view.trees.sessions,
    view.statusBar,
    view.usageBar,
    view.trees.loops,
    ...timers,
    { dispose: windowPieces.presence.dispose },
    ...assistant.disposables,
    { dispose: windowPieces.panels.dispose },
    { dispose: windowPieces.openings.dispose },
    { dispose: hub.supervisor.dispose },
    ...accountCommands(hub, windowPieces.panels),
    ...nodeCommands(hub, windowPieces.goToTerminal),
    ...screenCommands(hub, windowPieces.panels),
    ...serviceCommands(hub),
    ...featureCommands(hub),
  );
}

function protectTerminalsFromInheritedSession(
  context: vscode.ExtensionContext,
  log: vscode.LogOutputChannel,
): void {
  const inherited = emptyInheritedSession(context.environmentVariableCollection, process.env);
  const warning = inheritedSessionWarning(inherited);
  if (warning !== null) log.warn(warning);
}

function wire(context: vscode.ExtensionContext, log: vscode.LogOutputChannel): void {
  protectTerminalsFromInheritedSession(context, log);
  const view = createScreenView(log);
  const hooks: SupervisorHooks = { onEvent: () => undefined, onChange: () => undefined };
  const hub = createHub(context, { view, hooks });
  const { supervisor } = hub;
  const loopsRefresh = pieceSwitch(() =>
    every(LOOPS_REFRESH_MS, () => {
      refreshLoops(hub);
    }),
  );
  const windowPieces = startWindowPieces(hub);
  const clock = every(CLOCK_TICK_MS, () => {
    hub.render(supervisor.snapshot());
  });
  const assistant = startAssistantPieces(hub, { ...windowPieces, trees: view.trees });
  view.renderAssistant = assistant.render;
  leaveTheWindow = assistant.leave;
  view.faceFolder = assistant.faceFolder;
  hooks.onEvent = (event) => {
    if (event.type === 'loop.changed') refreshLoops(hub);
    assistant.onEvent(event);
  };
  const alertsWhileNeedsYouIsOn = {
    observe: (before: WorkspaceState | null, after: WorkspaceState | null) => {
      if (featureOn(after, 'needsYou')) windowPieces.alerts.observe(before, after);
    },
  };
  const follow = followChanges(hub, [alertsWhileNeedsYouIsOn, windowPieces.moves]);
  hooks.onChange = (snapshot) => {
    loopsRefresh.turn(featureOn(snapshot.workspace, 'loops'));
    follow(snapshot);
  };
  subscribeAll(hub, { view, timers: [clock, loopsRefresh], windowPieces, assistant });
  loopsRefresh.turn(featureOn(supervisor.snapshot().workspace, 'loops'));
  hub.render(supervisor.snapshot());
  supervisor.start();
}
