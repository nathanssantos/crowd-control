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

export function createSupervisor(dependencies: SupervisorDependencies): Supervisor {
  const { log, now } = dependencies;
  let connection: ConnectionState = { kind: 'searching', folder: dependencies.folder() };
  let workspace: WorkspaceState = emptyWorkspace();
  let loaded = false;
  let lastEventId = 0;
  let generation = 0;
  let failures = 0;
  let socket: EventSocket | null = null;
  let cancelRetry: () => void = () => undefined;
  let resumable: FoundService | null = null;

  function emit(): void {
    dependencies.onChange(snapshot());
  }

  function snapshot(): Snapshot {
    return { connection, workspace: loaded ? workspace : null };
  }

  function become(next: ConnectionState): void {
    connection = next;
    emit();
  }

  function stopEverything(): void {
    cancelRetry();
    cancelRetry = () => undefined;
    socket?.close();
    socket = null;
  }

  function scheduleRetry(): Date {
    const delay = retryDelayMs(failures);
    failures += 1;
    const ofThisGeneration = generation;
    cancelRetry = dependencies.later(delay, () => {
      if (ofThisGeneration === generation) void attempt();
    });
    return new Date(now().getTime() + delay);
  }

  function fail(folder: string, problem: Problem): void {
    log.warn(`Serviço fora do ar (${problem.kind}).`);
    const retryAt = scheduleRetry();
    become({ kind: 'unreachable', folder, problem, retryAt });
  }

  function fold(text: string): void {
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      log.warn('Descartei uma mensagem do serviço que não é JSON.');
      return;
    }
    let envelope;
    try {
      envelope = parseEnvelope(raw);
    } catch (error) {
      log.warn(`Descartei um evento que a extensão não lê: ${messageOf(error)}`);
      lastEventId = Math.max(lastEventId, idOf(raw));
      return;
    }
    if (envelope.id <= lastEventId) return;
    lastEventId = envelope.id;
    workspace = applyToWorkspace(workspace, envelope);
    emit();
    dependencies.onEvent(envelope);
  }

  function follow(service: FoundService, ofThisGeneration: number): void {
    socket = dependencies.openSocket(
      eventsSocketUrl(service.address.port, lastEventId),
      serviceHeaders(service.address),
      {
        onOpen: () => {
          if (ofThisGeneration !== generation) return;
          failures = 0;
          log.info(`Conectada ao serviço na porta ${String(service.address.port)}.`);
          become({ kind: 'connected', service });
        },
        onMessage: (text) => {
          if (ofThisGeneration === generation) fold(text);
        },
        onClose: (message) => {
          if (ofThisGeneration !== generation) return;
          socket = null;
          resumable = service;
          log.warn(`Perdi os eventos do serviço: ${message}`);
          const retryAt = scheduleRetry();
          become({ kind: 'reconnecting', service, message, retryAt });
        },
      },
    );
  }

  async function waitForTheStartedService(
    folder: string,
    ofThisGeneration: number,
  ): Promise<Location | null> {
    const deadline = now().getTime() + START_DEADLINE_MS;
    let location: Location = { kind: 'absent', reason: { kind: 'no_record' } };
    while (now().getTime() < deadline) {
      await dependencies.sleep(START_POLL_MS);
      if (ofThisGeneration !== generation) return null;
      location = await dependencies.locate(folder);
      if (ofThisGeneration !== generation) return null;
      if (location.kind === 'found') return location;
    }
    return location;
  }

  async function found(folder: string, ofThisGeneration: number): Promise<FoundService | null> {
    const location = await dependencies.locate(folder);
    if (ofThisGeneration !== generation) return null;
    if (location.kind === 'found') return location.service;
    if (!needsStarting(location.reason)) {
      fail(folder, location.reason);
      return null;
    }
    const plan = dependencies.startPlan();
    if (plan.kind !== 'command') {
      fail(folder, plan);
      return null;
    }
    if (!dependencies.claimStart(folder)) {
      log.info('Outra janela está subindo o serviço. Espero ele responder.');
      return waitUntilStarted(folder, null, ofThisGeneration);
    }
    let logFile: string;
    try {
      logFile = dependencies.start({
        command: plan.command,
        folder,
        environment: dependencies.environment,
      });
    } catch (error) {
      dependencies.releaseStart(folder);
      fail(folder, { kind: 'start_failed', message: messageOf(error) });
      return null;
    }
    log.info(`Subi o serviço com: ${plan.command}`);
    try {
      return await waitUntilStarted(folder, logFile, ofThisGeneration);
    } finally {
      dependencies.releaseStart(folder);
    }
  }

  async function waitUntilStarted(
    folder: string,
    logFile: string | null,
    ofThisGeneration: number,
  ): Promise<FoundService | null> {
    become({ kind: 'starting', folder, logFile });
    const started = await waitForTheStartedService(folder, ofThisGeneration);
    if (started === null) return null;
    if (started.kind === 'found') return started.service;
    fail(folder, { kind: 'start_timeout', logFile });
    return null;
  }

  function resumes(service: FoundService): boolean {
    return (
      loaded &&
      resumable !== null &&
      resumable.folder === service.folder &&
      resumable.record.pid === service.record.pid &&
      resumable.record.startedAt === service.record.startedAt
    );
  }

  async function connect(ofThisGeneration: number): Promise<void> {
    const folder = dependencies.folder();
    become({ kind: 'searching', folder });
    const service = await found(folder, ofThisGeneration);
    if (service === null) return;
    if (!resumes(service)) {
      let fresh: WorkspaceState;
      try {
        fresh = await dependencies.fetchWorkspace(service.address);
      } catch (error) {
        if (ofThisGeneration === generation) {
          fail(folder, { kind: 'workspace_failed', message: messageOf(error) });
        }
        return;
      }
      if (ofThisGeneration !== generation) return;
      workspace = fresh;
      loaded = true;
      lastEventId = fresh.lastEventId;
      emit();
    }
    resumable = null;
    follow(service, ofThisGeneration);
  }

  async function attempt(): Promise<void> {
    stopEverything();
    generation += 1;
    const ofThisGeneration = generation;
    try {
      await connect(ofThisGeneration);
    } catch (error) {
      if (ofThisGeneration === generation) {
        fail(dependencies.folder(), { kind: 'unexpected', message: messageOf(error) });
      }
    }
  }

  return {
    start: () => {
      void attempt();
    },
    refresh: () => {
      failures = 0;
      resumable = null;
      void attempt();
    },
    dispose: () => {
      generation += 1;
      stopEverything();
    },
    snapshot,
  };
}

function idOf(raw: unknown): number {
  if (typeof raw !== 'object' || raw === null) return 0;
  const id = (raw as { id?: unknown }).id;
  return typeof id === 'number' ? id : 0;
}
