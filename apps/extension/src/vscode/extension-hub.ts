import { loopWaitsForPerson, openLoopQuestions, type WorkspaceState } from '@crowd-control/core';
import type { LoopQuestion, Project } from '@crowd-control/protocol';
import * as vscode from 'vscode';
import { foldersToRegister } from '../accounts/account-actions.ts';
import { featureOn } from '../features/feature-switches.ts';
import {
  CONFIG_FOLDER_VARIABLE,
  environmentDescription,
  terminalEnvironmentFor,
} from '../accounts/terminal-account.ts';
import { missingInSetup } from '../screens/setup-needs.ts';
import { addressWhenConnected, type ServiceActions, serviceActions } from '../service/actions.ts';
import { messageOf } from '../service/service-client.ts';
import type { Snapshot, Supervisor } from '../service/supervisor.ts';
import { loopsRefreshKey, type ProjectLoops } from '../views/loops.ts';
import { projectOfFolders, projectsOfFolders } from '../views/usage.ts';

export type WithService = (act: (actions: ServiceActions) => Promise<void>) => Promise<void>;

export const NO_SERVICE = 'Sem conexão com o serviço do Crowd Control.';

export interface ExtensionState {
  loops: ProjectLoops[] | null;
  setupNeeds: Record<string, number>;
  lastWorkspace: WorkspaceState | null;
  loopsKey: string;
  setupKey: string;
  appliedEnvironment: string;
  registering: Set<string>;
}

export interface Hub {
  context: vscode.ExtensionContext;
  log: vscode.LogOutputChannel;
  state: ExtensionState;
  supervisor: Supervisor;
  withService: WithService;
  render: (snapshot: Snapshot) => void;
}

export function initialState(): ExtensionState {
  return {
    loops: null,
    setupNeeds: {},
    lastWorkspace: null,
    loopsKey: '',
    setupKey: '',
    appliedEnvironment: '',
    registering: new Set(),
  };
}

export function workspaceFolders(): string[] {
  return (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath);
}

export function withServiceOf(supervisor: Supervisor): WithService {
  return async (act) => {
    const address = addressWhenConnected(supervisor.snapshot().connection);
    if (address === null) {
      void vscode.window.showWarningMessage(NO_SERVICE);
      return;
    }
    try {
      await act(serviceActions(address, fetch));
    } catch (error) {
      void vscode.window.showErrorMessage(`O serviço recusou o pedido: ${messageOf(error)}`);
    }
  };
}

function isConnected(hub: Hub): boolean {
  return addressWhenConnected(hub.supervisor.snapshot().connection) !== null;
}

async function questionsOfLoop(
  actions: ServiceActions,
  loop: { projectId: string; scope: string },
): Promise<readonly [string, LoopQuestion[]]> {
  const ledger = await actions.ledger(loop.projectId, loop.scope).catch(() => null);
  return [loop.scope, ledger ? openLoopQuestions(ledger) : []] as const;
}

async function loopsOfProject(actions: ServiceActions, project: Project): Promise<ProjectLoops> {
  const listing = await actions.loops(project.id).catch(() => null);
  const found = listing?.available ? listing.loops : [];
  const waiting = found.filter((loop) => loopWaitsForPerson(loop, new Date()));
  const asked = await Promise.all(
    waiting.map((loop) => questionsOfLoop(actions, { projectId: project.id, scope: loop.scope })),
  );
  return { project, loops: found, questions: Object.fromEntries(asked) };
}

export function refreshLoops(hub: Hub): void {
  if (!isConnected(hub)) return;
  if (!featureOn(hub.supervisor.snapshot().workspace, 'loops')) return;
  void hub.withService(async (actions) => {
    const workspace = hub.supervisor.snapshot().workspace;
    if (workspace === null) return;
    hub.state.loops = await Promise.all(
      Object.values(workspace.projects).map((project) => loopsOfProject(actions, project)),
    );
    hub.render(hub.supervisor.snapshot());
  });
}

async function setupNeedOf(
  actions: ServiceActions,
  projectId: string,
): Promise<readonly [string, number]> {
  const response = await actions.checkSetup(projectId).catch(() => null);
  return [projectId, response === null ? 0 : missingInSetup(response)] as const;
}

function refreshSetup(hub: Hub): void {
  if (!isConnected(hub)) return;
  void hub.withService(async (actions) => {
    const workspace = hub.supervisor.snapshot().workspace;
    if (workspace === null) return;
    const mine = projectsOfFolders(workspace.projects, workspaceFolders());
    const checked = await Promise.all(mine.map((projectId) => setupNeedOf(actions, projectId)));
    hub.state.setupNeeds = Object.fromEntries(checked);
    hub.render(hub.supervisor.snapshot());
  });
}

export function refreshProjectChecks(hub: Hub): void {
  refreshLoops(hub);
  refreshSetup(hub);
}

function followLoopsAndSetup(hub: Hub, snapshot: Snapshot): void {
  const { state } = hub;
  if (snapshot.connection.kind !== 'connected' || snapshot.workspace === null) return;
  const nextLoopsKey = `${String(featureOn(snapshot.workspace, 'loops'))}:${loopsRefreshKey(snapshot.workspace)}`;
  if (nextLoopsKey !== state.loopsKey) {
    state.loopsKey = nextLoopsKey;
    refreshLoops(hub);
  }
  const nextSetupKey = JSON.stringify(
    projectsOfFolders(snapshot.workspace.projects, workspaceFolders()),
  );
  if (nextSetupKey !== state.setupKey) {
    state.setupKey = nextSetupKey;
    refreshSetup(hub);
  }
}

function applyEnvironment(hub: Hub, workspace: WorkspaceState | null): void {
  if (workspace === null) return;
  const environment = terminalEnvironmentFor({
    workspace,
    projectId: projectOfFolders(workspace.projects, workspaceFolders()),
    now: new Date(),
  });
  const signature = JSON.stringify(environment);
  if (signature === hub.state.appliedEnvironment) return;
  hub.state.appliedEnvironment = signature;
  const collection = hub.context.environmentVariableCollection;
  if (environment.kind === 'set') collection.replace(CONFIG_FOLDER_VARIABLE, environment.folder);
  if (environment.kind === 'remove') collection.delete(CONFIG_FOLDER_VARIABLE);
  collection.description = environmentDescription(environment) ?? undefined;
  hub.log.info(`Terminais novos: ${environment.kind}.`);
}

export function registerFolders(hub: Hub): void {
  const { registering } = hub.state;
  const snapshot = hub.supervisor.snapshot();
  if (snapshot.connection.kind !== 'connected' || snapshot.workspace === null) return;
  for (const folder of foldersToRegister(workspaceFolders(), snapshot.workspace.projects)) {
    if (registering.has(folder.path)) continue;
    registering.add(folder.path);
    void hub
      .withService((actions) => actions.registerProject(folder.path, folder.name))
      .finally(() => registering.delete(folder.path));
  }
}

interface WorkspaceObserver {
  observe: (before: WorkspaceState | null, after: WorkspaceState | null) => void;
}

export function followChanges(
  hub: Hub,
  observers: readonly WorkspaceObserver[],
): (snapshot: Snapshot) => void {
  return (snapshot) => {
    for (const observer of observers) observer.observe(hub.state.lastWorkspace, snapshot.workspace);
    hub.state.lastWorkspace = snapshot.workspace;
    applyEnvironment(hub, snapshot.workspace);
    registerFolders(hub);
    followLoopsAndSetup(hub, snapshot);
    hub.render(snapshot);
  };
}
