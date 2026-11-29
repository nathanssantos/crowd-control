import { applyToWorkspace, emptyWorkspace, type WorkspaceState } from '@crowd-control/core';
import { type EventEnvelope, parseEnvelope } from '@crowd-control/protocol';
import type { OpenEventSocket, EventSocket } from './event-socket.ts';
import { type AbsentReason, type FoundService, type Location, needsStarting } from './locate.ts';
import {
  eventsSocketUrl,
  messageOf,
  type ServiceAddress,
  serviceHeaders,
} from './service-client.ts';
import type { StartPlan } from './start-plan.ts';
import type { StartRequest } from './starter.ts';

export type Problem =
  | AbsentReason
  | { kind: 'no_command' }
  | { kind: 'no_node'; wanted: string }
  | { kind: 'start_failed'; message: string }
  | { kind: 'start_timeout'; logFile: string | null }
  | { kind: 'workspace_failed'; message: string }
  | { kind: 'unexpected'; message: string };

export type ConnectionState =
  | { kind: 'searching'; folder: string }
  | { kind: 'starting'; folder: string; logFile: string | null }
  | { kind: 'connected'; service: FoundService }
  | { kind: 'reconnecting'; service: FoundService; message: string; retryAt: Date }
  | { kind: 'unreachable'; folder: string; problem: Problem; retryAt: Date };

export interface Snapshot {
  connection: ConnectionState;
  workspace: WorkspaceState | null;
}

export interface Logger {
  info: (message: string) => void;
  warn: (message: string) => void;
}

export interface SupervisorDependencies {
  folder: () => string;
  startPlan: () => StartPlan;
  claimStart: (folder: string) => boolean;
  releaseStart: (folder: string) => void;
  environment: Readonly<Record<string, string | undefined>>;
  locate: (folder: string) => Promise<Location>;
  start: (request: StartRequest) => string;
  fetchWorkspace: (address: ServiceAddress) => Promise<WorkspaceState>;
  openSocket: OpenEventSocket;
  now: () => Date;
  later: (delayMs: number, task: () => void) => () => void;
  sleep: (delayMs: number) => Promise<void>;
  log: Logger;
  onChange: (snapshot: Snapshot) => void;
  onEvent: (event: EventEnvelope) => void;
}

export interface Supervisor {
  start: () => void;
  refresh: () => void;
  dispose: () => void;
  snapshot: () => Snapshot;
}

const FIRST_RETRY_MS = 1000;
export const LONGEST_RETRY_MS = 1000 * 30; // 30 s
export const START_DEADLINE_MS = 1000 * 60; // 1 min
const START_POLL_MS = 500;

export function retryDelayMs(failures: number): number {
  return Math.min(FIRST_RETRY_MS * 2 ** failures, LONGEST_RETRY_MS);
}

interface SupervisorState {
  connection: ConnectionState;
  workspace: WorkspaceState;
  loaded: boolean;
  lastEventId: number;
  generation: number;
  failures: number;
  socket: EventSocket | null;
  cancelRetry: () => void;
  resumable: FoundService | null;
}

interface SupervisorContext {
  dependencies: SupervisorDependencies;
  state: SupervisorState;
  retry: () => void;
}

interface AttemptScope extends SupervisorContext {
  ofThisGeneration: number;
}

function isCurrent(scope: AttemptScope): boolean {
  return scope.ofThisGeneration === scope.state.generation;
}

function snapshotOf(state: SupervisorState): Snapshot {
  return { connection: state.connection, workspace: state.loaded ? state.workspace : null };
}

function emit(context: SupervisorContext): void {
  context.dependencies.onChange(snapshotOf(context.state));
}

function become(context: SupervisorContext, next: ConnectionState): void {
  context.state.connection = next;
  emit(context);
}

function stopEverything(state: SupervisorState): void {
  state.cancelRetry();
  state.cancelRetry = () => undefined;
  state.socket?.close();
  state.socket = null;
}

function scheduleRetry(context: SupervisorContext): Date {
  const { dependencies, state } = context;
  const delay = retryDelayMs(state.failures);
  state.failures += 1;
  const ofThisGeneration = state.generation;
  state.cancelRetry = dependencies.later(delay, () => {
    if (ofThisGeneration === state.generation) context.retry();
  });
  return new Date(dependencies.now().getTime() + delay);
}

function fail(context: SupervisorContext, failure: { folder: string; problem: Problem }): void {
  const { folder, problem } = failure;
  context.dependencies.log.warn(`Serviço fora do ar (${problem.kind}).`);
  const retryAt = scheduleRetry(context);
  become(context, { kind: 'unreachable', folder, problem, retryAt });
}

function parsedOrUndefined(context: SupervisorContext, text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    context.dependencies.log.warn('Descartei uma mensagem do serviço que não é JSON.');
    return undefined;
  }
}

function fold(context: SupervisorContext, text: string): void {
  const { dependencies, state } = context;
  const raw = parsedOrUndefined(context, text);
  if (raw === undefined) return;
  let envelope;
  try {
    envelope = parseEnvelope(raw);
  } catch (error) {
    dependencies.log.warn(`Descartei um evento que a extensão não lê: ${messageOf(error)}`);
    state.lastEventId = Math.max(state.lastEventId, idOf(raw));
    return;
  }
  if (envelope.id <= state.lastEventId) return;
  state.lastEventId = envelope.id;
  state.workspace = applyToWorkspace(state.workspace, envelope);
  emit(context);
  dependencies.onEvent(envelope);
}

function follow(scope: AttemptScope, service: FoundService): void {
  const { dependencies, state } = scope;
  state.socket = dependencies.openSocket({
    url: eventsSocketUrl(service.address.port, state.lastEventId),
    headers: serviceHeaders(service.address),
    handlers: {
      onOpen: () => {
        if (!isCurrent(scope)) return;
        state.failures = 0;
        dependencies.log.info(`Conectada ao serviço na porta ${String(service.address.port)}.`);
        become(scope, { kind: 'connected', service });
      },
      onMessage: (text) => {
        if (isCurrent(scope)) fold(scope, text);
      },
      onClose: (message) => {
        if (!isCurrent(scope)) return;
        state.socket = null;
        state.resumable = service;
        dependencies.log.warn(`Perdi os eventos do serviço: ${message}`);
        const retryAt = scheduleRetry(scope);
        become(scope, { kind: 'reconnecting', service, message, retryAt });
      },
    },
  });
}

async function waitForTheStartedService(
  scope: AttemptScope,
  folder: string,
): Promise<Location | null> {
  const { dependencies } = scope;
  const deadline = dependencies.now().getTime() + START_DEADLINE_MS;
  let location: Location = { kind: 'absent', reason: { kind: 'no_record' } };
  while (dependencies.now().getTime() < deadline) {
    await dependencies.sleep(START_POLL_MS);
    if (!isCurrent(scope)) return null;
    location = await dependencies.locate(folder);
    if (!isCurrent(scope)) return null;
    if (location.kind === 'found') return location;
  }
  return location;
}

async function waitUntilStarted(
  scope: AttemptScope,
  start: { folder: string; logFile: string | null },
): Promise<FoundService | null> {
  const { folder, logFile } = start;
  become(scope, { kind: 'starting', folder, logFile });
  const started = await waitForTheStartedService(scope, folder);
  if (started === null) return null;
  if (started.kind === 'found') return started.service;
  fail(scope, { folder, problem: { kind: 'start_timeout', logFile } });
  return null;
}

async function startAndWait(
  scope: AttemptScope,
  start: { folder: string; command: string },
): Promise<FoundService | null> {
  const { dependencies } = scope;
  const { folder, command } = start;
  let logFile: string;
  try {
    logFile = dependencies.start({ command, folder, environment: dependencies.environment });
  } catch (error) {
    dependencies.releaseStart(folder);
    fail(scope, { folder, problem: { kind: 'start_failed', message: messageOf(error) } });
    return null;
  }
  dependencies.log.info(`Subi o serviço com: ${command}`);
  try {
    return await waitUntilStarted(scope, { folder, logFile });
  } finally {
    dependencies.releaseStart(folder);
  }
}

async function found(scope: AttemptScope, folder: string): Promise<FoundService | null> {
  const { dependencies } = scope;
  const location = await dependencies.locate(folder);
  if (!isCurrent(scope)) return null;
  if (location.kind === 'found') return location.service;
  if (!needsStarting(location.reason)) {
    fail(scope, { folder, problem: location.reason });
    return null;
  }
  const plan = dependencies.startPlan();
  if (plan.kind !== 'command') {
    fail(scope, { folder, problem: plan });
    return null;
  }
  if (!dependencies.claimStart(folder)) {
    dependencies.log.info('Outra janela está subindo o serviço. Espero ele responder.');
    return waitUntilStarted(scope, { folder, logFile: null });
  }
  return startAndWait(scope, { folder, command: plan.command });
}

function resumes(state: SupervisorState, service: FoundService): boolean {
  const { resumable } = state;
  return (
    state.loaded &&
    resumable !== null &&
    resumable.folder === service.folder &&
    resumable.record.pid === service.record.pid &&
    resumable.record.startedAt === service.record.startedAt
  );
}

async function loadWorkspace(
  scope: AttemptScope,
  connection: { folder: string; service: FoundService },
): Promise<boolean> {
  const { dependencies, state } = scope;
  let fresh: WorkspaceState;
  try {
    fresh = await dependencies.fetchWorkspace(connection.service.address);
  } catch (error) {
    if (isCurrent(scope)) {
      const problem: Problem = { kind: 'workspace_failed', message: messageOf(error) };
      fail(scope, { folder: connection.folder, problem });
    }
    return false;
  }
  if (!isCurrent(scope)) return false;
  state.workspace = fresh;
  state.loaded = true;
  state.lastEventId = fresh.lastEventId;
  emit(scope);
  return true;
}

async function connect(scope: AttemptScope): Promise<void> {
  const folder = scope.dependencies.folder();
  become(scope, { kind: 'searching', folder });
  const service = await found(scope, folder);
  if (service === null) return;
  if (!resumes(scope.state, service) && !(await loadWorkspace(scope, { folder, service }))) return;
  scope.state.resumable = null;
  follow(scope, service);
}

async function attempt(context: SupervisorContext): Promise<void> {
  const { dependencies, state } = context;
  stopEverything(state);
  state.generation += 1;
  const scope: AttemptScope = { ...context, ofThisGeneration: state.generation };
  try {
    await connect(scope);
  } catch (error) {
    if (isCurrent(scope)) {
      const problem: Problem = { kind: 'unexpected', message: messageOf(error) };
      fail(context, { folder: dependencies.folder(), problem });
    }
  }
}

export function createSupervisor(dependencies: SupervisorDependencies): Supervisor {
  const state: SupervisorState = {
    connection: { kind: 'searching', folder: dependencies.folder() },
    workspace: emptyWorkspace(),
    loaded: false,
    lastEventId: 0,
    generation: 0,
    failures: 0,
    socket: null,
    cancelRetry: () => undefined,
    resumable: null,
  };
  const context: SupervisorContext = {
    dependencies,
    state,
    retry: () => {
      void attempt(context);
    },
  };
  return {
    start: context.retry,
    refresh: () => {
      state.failures = 0;
      state.resumable = null;
      void attempt(context);
    },
    dispose: () => {
      state.generation += 1;
      stopEverything(state);
    },
    snapshot: () => snapshotOf(state),
  };
}

function idOf(raw: unknown): number {
  if (typeof raw !== 'object' || raw === null) return 0;
  const id = (raw as { id?: unknown }).id;
  return typeof id === 'number' ? id : 0;
}
