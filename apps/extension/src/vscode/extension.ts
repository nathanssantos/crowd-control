import { homedir } from 'node:os';
import * as vscode from 'vscode';
import { dataFolderOf } from '../service/data-folder.ts';
import { openWebSocket } from '../service/event-socket.ts';
import { locateService, processIsAlive } from '../service/locate.ts';
import { fetchWorkspace, messageOf } from '../service/service-client.ts';
import { serviceCommandOf, startService } from '../service/starter.ts';
import { createSupervisor, type Snapshot } from '../service/supervisor.ts';
import { screenOf, serviceReport } from '../views/status.ts';
import { NodeTree } from './node-tree.ts';

const SECTION = 'crowdControl';
const CLOCK_TICK_MS = 1000 * 30; // 30 s
const STATUS_PRIORITY = 100;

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

  const render = (snapshot: Snapshot) => {
    const screen = screenOf(snapshot, { now: new Date() }, log);
    statusBar.text = screen.statusBar.text;
    statusBar.tooltip = screen.statusBar.tooltip;
    statusBar.accessibilityInformation = { label: screen.statusBar.accessibleLabel };
    statusBar.backgroundColor = screen.statusBar.alarming
      ? new vscode.ThemeColor('statusBarItem.warningBackground')
      : undefined;
    needsYou.show(screen.needsYou);
    sessions.show(screen.sessions);
  };

  const supervisor = createSupervisor({
    folder: () =>
      dataFolderOf({
        environment: process.env,
        setting: settings().get<string>('home') ?? '',
        homeDirectory: homedir(),
      }),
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
    onChange: render,
  });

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
    { dispose: supervisor.dispose },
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
