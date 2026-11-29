import { emptyWorkspace, type WorkspaceState } from '@crowd-control/core';
import { PROTOCOL_VERSION } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { terminal, workspaceWith } from '../testing/workspaces.ts';
import type { EventSocketHandlers } from './event-socket.ts';
import type { FoundService, Location } from './locate.ts';
import type { StartPlan } from './start-plan.ts';
import {
  createSupervisor,
  LONGEST_RETRY_MS,
  retryDelayMs,
  START_DEADLINE_MS,
  type Snapshot,
  type SupervisorDependencies,
} from './supervisor.ts';

const FOLDER = '/data/crowd-control';

let stopNow: () => void = () => undefined;

function serviceOf(pid = 10): FoundService {
  return {
    folder: FOLDER,
    record: { pid, port: 4341, startedAt: `2026-11-27T12:00:0${String(pid % 10)}.000Z` },
    address: { port: 4341, token: 'the-token' },
    info: { protocolVersion: PROTOCOL_VERSION, lastEventId: 3 },
  };
}

const found = (pid = 10): Location => ({ kind: 'found', service: serviceOf(pid) });
const absent = (reason: Extract<Location, { kind: 'absent' }>['reason']): Location => ({
  kind: 'absent',
  reason,
});

interface OpenedSocket {
  url: string;
  headers: Record<string, string>;
  handlers: EventSocketHandlers;
  closed: boolean;
}

type Lazy<T> = T | (() => T);

function valueOf<T>(lazy: Lazy<T>): T {
  return typeof lazy === 'function' ? (lazy as () => T)() : lazy;
}

function bench(options: {
  locations: Lazy<Location | Error>[];
  workspaces?: Lazy<WorkspaceState | Error>[];
  plan?: StartPlan;
  start?: () => string;
  lockHeldElsewhere?: boolean;
}) {
  let time = Date.UTC(2026, 10, 27, 12, 0, 0);
  const timers: { at: number; task: () => void; cancelled: boolean }[] = [];
  const sockets: OpenedSocket[] = [];
  const snapshots: Snapshot[] = [];
  const events: string[] = [];
  const locks: string[] = [];
  const warnings: string[] = [];
  const started: string[] = [];
  const workspaces = options.workspaces ?? [workspaceWith({})];
  let fetched = 0;
  let located = 0;
  const dependencies: SupervisorDependencies = {
    folder: () => FOLDER,
    startPlan: () => options.plan ?? { kind: 'command', command: 'crowd-control' },
    claimStart: (folder) => {
      expect(folder).toBe(FOLDER);
      locks.push('claim');
      return options.lockHeldElsewhere !== true;
    },
    releaseStart: (folder) => {
      expect(folder).toBe(FOLDER);
      locks.push('release');
    },
    environment: { PATH: '/bin' },
    locate: (folder) => {
      expect(folder).toBe(FOLDER);
      const lazy = options.locations[Math.min(located, options.locations.length - 1)];
      const next = lazy === undefined ? undefined : valueOf(lazy);
      located += 1;
      if (next instanceof Error) return Promise.reject(next);
      return Promise.resolve(next ?? found());
    },
    start:
      options.start ??
      ((request) => {
        started.push(request.command);
        return `${request.folder}/service.log`;
      }),
    fetchWorkspace: () => {
      const lazy = workspaces[Math.min(fetched, workspaces.length - 1)];
      const next = lazy === undefined ? undefined : valueOf(lazy);
      fetched += 1;
      if (next instanceof Error) return Promise.reject(next);
      return Promise.resolve(structuredClone(next ?? emptyWorkspace()));
    },
    openSocket: ({ url, headers, handlers }) => {
      const socket: OpenedSocket = { url, headers, handlers, closed: false };
      sockets.push(socket);
      return {
        close: () => {
          socket.closed = true;
        },
      };
    },
    now: () => new Date(time),
    later: (delayMs, task) => {
      const timer = { at: time + delayMs, task, cancelled: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
    sleep: (delayMs) => {
      time += delayMs;
      return Promise.resolve();
    },
    log: { info: () => undefined, warn: (message) => warnings.push(message) },
    onChange: (snapshot) => snapshots.push(snapshot),
    onEvent: (event) => events.push(event.type),
  };
  const supervisor = createSupervisor(dependencies);
  return {
    supervisor,
    sockets,
    snapshots,
    events,
    locks,
    warnings,
    started,
    timers,
    fetchedCount: () => fetched,
    lastSocket: () => {
      const socket = sockets.at(-1);
      if (!socket) throw new Error('no socket was opened');
      return socket;
    },
    connection: () => supervisor.snapshot().connection,
    settle: () => new Promise((resolve) => setTimeout(resolve, 0)),
    async runNextTimer() {
      const next = timers
        .filter((timer) => !timer.cancelled)
        .sort((a, b) => a.at - b.at)
        .at(0);
      if (!next) throw new Error('no timer is waiting');
      next.cancelled = true;
      time = next.at;
      next.task();
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
    pendingTimers: () => timers.filter((timer) => !timer.cancelled).length,
  };
}

function sessionSeen(id: number, title: string) {
  return JSON.stringify({
    id,
    at: '2026-11-27T12:01:00.000Z',
    stream: 'terminals',
    type: 'terminal.session_seen',
    payload: { session: terminal({ title }) },
  });
}

describe('connecting to the service', () => {
  it('reads the workspace, then follows the events after its last id', async () => {
    const { supervisor, lastSocket, connection, settle, snapshots } = bench({
      locations: [found()],
      workspaces: [{ ...workspaceWith({}), lastEventId: 41 }],
    });
    expect(supervisor.snapshot()).toEqual({
      connection: { kind: 'searching', folder: FOLDER },
      workspace: null,
    });
    supervisor.start();
    await settle();
    expect(lastSocket().url).toBe('ws://127.0.0.1:4341/api/events?after=41');
    expect(lastSocket().headers).toEqual({
      cookie: 'crowd_control_session=the-token',
      origin: 'http://127.0.0.1:4341',
      accept: 'application/json',
    });
    expect(connection().kind).toBe('searching');
    lastSocket().handlers.onOpen();
    expect(connection()).toEqual({ kind: 'connected', service: serviceOf() });
    expect(snapshots.at(-1)?.workspace?.lastEventId).toBe(41);
  });

  it('folds each new event into the workspace and skips what it already has', async () => {
    const { supervisor, lastSocket, settle, events } = bench({
      locations: [found()],
      workspaces: [{ ...workspaceWith({}), lastEventId: 5 }],
    });
    supervisor.start();
    await settle();
    lastSocket().handlers.onOpen();
    lastSocket().handlers.onMessage(sessionSeen(6, 'Primeiro'));
    lastSocket().handlers.onMessage(sessionSeen(5, 'Velho'));
    expect(supervisor.snapshot().workspace?.terminals.t1?.title).toBe('Primeiro');
    expect(supervisor.snapshot().workspace?.lastEventId).toBe(6);
    expect(events).toEqual(['terminal.session_seen']);
  });

  it('warns about a message it cannot read and keeps going', async () => {
    const { supervisor, lastSocket, settle, warnings } = bench({ locations: [found()] });
    supervisor.start();
    await settle();
    lastSocket().handlers.onMessage('not json');
    lastSocket().handlers.onMessage('5');
    lastSocket().handlers.onMessage('{"type":"nobody.knows"}');
    expect(warnings).toEqual([
      'Descartei uma mensagem do serviço que não é JSON.',
      expect.stringContaining('Descartei um evento que a extensão não lê'),
      expect.stringContaining('Descartei um evento que a extensão não lê'),
    ]);
    expect(supervisor.snapshot().workspace).not.toBeNull();
  });
});

describe('when the events stop', () => {
  it('waits, then resumes the same service from the last event it read', async () => {
    const bed = bench({
      locations: [found()],
      workspaces: [{ ...workspaceWith({}), lastEventId: 5 }],
    });
    bed.supervisor.start();
    await bed.settle();
    bed.lastSocket().handlers.onOpen();
    bed.lastSocket().handlers.onMessage(sessionSeen(6, 'Primeiro'));
    bed
      .lastSocket()
      .handlers.onMessage(
        JSON.stringify({ id: 9, at: '', stream: 'x', type: 'future.event', payload: {} }),
      );
    bed.lastSocket().handlers.onClose('closed with 1006');
    expect(bed.connection()).toEqual({
      kind: 'reconnecting',
      service: serviceOf(),
      message: 'closed with 1006',
      retryAt: new Date(Date.UTC(2026, 10, 27, 12, 0, 1)),
    });
    expect(bed.supervisor.snapshot().workspace?.terminals.t1?.title).toBe('Primeiro');
    await bed.runNextTimer();
    expect(bed.fetchedCount()).toBe(1);
    expect(bed.lastSocket().url).toBe('ws://127.0.0.1:4341/api/events?after=9');
  });

  it('reads the whole workspace again when the service was restarted', async () => {
    const bed = bench({
      locations: [found(10), found(11)],
      workspaces: [workspaceWith({}), { ...workspaceWith({}), lastEventId: 80 }],
    });
    bed.supervisor.start();
    await bed.settle();
    bed.lastSocket().handlers.onClose('closed with 1006');
    await bed.runNextTimer();
    expect(bed.fetchedCount()).toBe(2);
    expect(bed.lastSocket().url).toBe('ws://127.0.0.1:4341/api/events?after=80');
  });

  it('waits longer after each failure, up to the longest wait, and starts over on success', async () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(retryDelayMs)).toEqual([
      1000, 2000, 4000, 8000, 16000, 30000, 30000,
    ]);
    expect(retryDelayMs(20)).toBe(LONGEST_RETRY_MS);
    const bed = bench({ locations: [found()] });
    bed.supervisor.start();
    await bed.settle();
    bed.lastSocket().handlers.onClose('one');
    await bed.runNextTimer();
    bed.lastSocket().handlers.onClose('two');
    expect(bed.timers.at(-1)?.at).toBe(Date.UTC(2026, 10, 27, 12, 0, 1) + 2000);
    await bed.runNextTimer();
    bed.lastSocket().handlers.onOpen();
    bed.lastSocket().handlers.onClose('three');
    expect(bed.timers.at(-1)?.at).toBe(Date.UTC(2026, 10, 27, 12, 0, 3) + 1000);
  });
});

describe('when there is no service to trust', () => {
  it('does not start a second service over one that refuses the token, and retries', async () => {
    const bed = bench({
      locations: [absent({ kind: 'refused', port: 4341, status: 401 }), found()],
    });
    bed.supervisor.start();
    await bed.settle();
    expect(bed.started).toEqual([]);
    expect(bed.connection()).toMatchObject({
      kind: 'unreachable',
      folder: FOLDER,
      problem: { kind: 'refused', status: 401 },
    });
    expect(bed.supervisor.snapshot().workspace).toBeNull();
    await bed.runNextTimer();
    expect(bed.sockets).toHaveLength(1);
  });

  it('starts the service when none is announced, and connects once it answers', async () => {
    const bed = bench({
      locations: [
        absent({ kind: 'no_record' }),
        absent({ kind: 'not_answering', port: 4341, message: 'ECONNREFUSED' }),
        found(),
      ],
    });
    bed.supervisor.start();
    await bed.settle();
    expect(bed.started).toEqual(['crowd-control']);
    expect(bed.locks).toEqual(['claim', 'release']);
    expect(bed.snapshots.map((snapshot) => snapshot.connection.kind)).toContain('starting');
    bed.lastSocket().handlers.onOpen();
    expect(bed.connection().kind).toBe('connected');
  });

  it('waits for the service another window is starting, without starting one', async () => {
    const bed = bench({
      locations: [absent({ kind: 'no_record' }), absent({ kind: 'no_record' }), found()],
      lockHeldElsewhere: true,
    });
    bed.supervisor.start();
    await bed.settle();
    expect(bed.started).toEqual([]);
    expect(bed.locks).toEqual(['claim']);
    expect(bed.snapshots.map((snapshot) => snapshot.connection)).toContainEqual({
      kind: 'starting',
      folder: FOLDER,
      logFile: null,
    });
    expect(bed.sockets).toHaveLength(1);
  });

  it('gives up on the other window after the deadline', async () => {
    const bed = bench({ locations: [absent({ kind: 'no_record' })], lockHeldElsewhere: true });
    bed.supervisor.start();
    await bed.settle();
    expect(bed.connection()).toMatchObject({
      kind: 'unreachable',
      problem: { kind: 'start_timeout', logFile: null },
    });
  });

  it('says which Node is missing instead of starting', async () => {
    const bed = bench({
      locations: [absent({ kind: 'no_record' })],
      plan: { kind: 'no_node', wanted: '24.18.0' },
    });
    bed.supervisor.start();
    await bed.settle();
    expect(bed.connection()).toMatchObject({
      kind: 'unreachable',
      problem: { kind: 'no_node', wanted: '24.18.0' },
    });
    expect(bed.locks).toEqual([]);
  });

  it('starts the service again when the announced process is gone', async () => {
    const bed = bench({ locations: [absent({ kind: 'process_gone', pid: 99 }), found()] });
    bed.supervisor.start();
    await bed.settle();
    expect(bed.started).toEqual(['crowd-control']);
  });

  it('says so when it does not know how to start the service', async () => {
    const bed = bench({ locations: [absent({ kind: 'no_record' })], plan: { kind: 'no_command' } });
    bed.supervisor.start();
    await bed.settle();
    expect(bed.connection()).toMatchObject({
      kind: 'unreachable',
      problem: { kind: 'no_command' },
    });
  });

  it('says so when the command does not start', async () => {
    const bed = bench({
      locations: [absent({ kind: 'no_record' })],
      start: () => {
        throw new Error('EACCES');
      },
    });
    bed.supervisor.start();
    await bed.settle();
    expect(bed.connection()).toMatchObject({
      kind: 'unreachable',
      problem: { kind: 'start_failed', message: 'EACCES' },
    });
    expect(bed.locks).toEqual(['claim', 'release']);
  });

  it('gives up waiting for a started service after the deadline, pointing to its log', async () => {
    const bed = bench({ locations: [absent({ kind: 'no_record' })] });
    bed.supervisor.start();
    await bed.settle();
    expect(bed.connection()).toMatchObject({
      kind: 'unreachable',
      problem: { kind: 'start_timeout', logFile: `${FOLDER}/service.log` },
    });
    const unreachable = bed.connection();
    expect(unreachable.kind === 'unreachable' && unreachable.retryAt.getTime()).toBe(
      Date.UTC(2026, 10, 27, 12, 0, 0) + START_DEADLINE_MS + 1000,
    );
  });

  it('says so when the service answers but does not hand over its state', async () => {
    const bed = bench({
      locations: [found()],
      workspaces: [new Error('the service answered 500')],
    });
    bed.supervisor.start();
    await bed.settle();
    expect(bed.connection()).toMatchObject({
      kind: 'unreachable',
      problem: { kind: 'workspace_failed', message: 'the service answered 500' },
    });
    expect(bed.sockets).toHaveLength(0);
  });

  it('never lets an unexpected failure escape', async () => {
    const bed = bench({ locations: [new Error('disk gone')] });
    bed.supervisor.start();
    await bed.settle();
    expect(bed.connection()).toMatchObject({
      kind: 'unreachable',
      problem: { kind: 'unexpected', message: 'disk gone' },
    });
    expect(bed.warnings).toEqual(['Serviço fora do ar (unexpected).']);
  });
});

describe('refreshing and stopping', () => {
  it('refresh reads the whole workspace again, and ignores the attempt it replaced', async () => {
    const bed = bench({
      locations: [found()],
      workspaces: [workspaceWith({}), { ...workspaceWith({}), lastEventId: 50 }],
    });
    bed.supervisor.start();
    bed.supervisor.refresh();
    await bed.settle();
    expect(bed.sockets).toHaveLength(1);
    const first = bed.lastSocket();
    bed.supervisor.refresh();
    await bed.settle();
    expect(first.closed).toBe(true);
    expect(bed.fetchedCount()).toBe(2);
    expect(bed.lastSocket().url).toBe('ws://127.0.0.1:4341/api/events?after=50');
    first.handlers.onOpen();
    first.handlers.onMessage(sessionSeen(99, 'Tarde'));
    first.handlers.onClose('late');
    expect(bed.connection().kind).toBe('searching');
    expect(bed.supervisor.snapshot().workspace?.terminals).toEqual({});
  });

  it('dispose closes the socket, cancels the retry and ignores what arrives later', async () => {
    const bed = bench({ locations: [absent({ kind: 'refused', port: 4341, status: 401 })] });
    bed.supervisor.start();
    await bed.settle();
    expect(bed.pendingTimers()).toBe(1);
    bed.supervisor.dispose();
    expect(bed.pendingTimers()).toBe(0);
  });

  it('dispose while it looks for the service leaves everything as it was', async () => {
    const bed = bench({ locations: [absent({ kind: 'no_record' })] });
    bed.supervisor.start();
    bed.supervisor.dispose();
    await bed.settle();
    expect(bed.started).toEqual([]);
    expect(bed.connection().kind).toBe('searching');
    expect(bed.pendingTimers()).toBe(0);
  });

  it('dispose while the started service comes up stops waiting for it', async () => {
    const holder: { dispose: () => void } = { dispose: () => undefined };
    const bed = bench({
      locations: [absent({ kind: 'no_record' })],
      start: () => {
        holder.dispose();
        return `${FOLDER}/service.log`;
      },
    });
    holder.dispose = bed.supervisor.dispose;
    bed.supervisor.start();
    await bed.settle();
    expect(bed.connection().kind).toBe('starting');
    expect(bed.pendingTimers()).toBe(0);
  });

  it.each([
    ['the workspace arrives', { workspaces: [() => (stopNow(), workspaceWith({}))] }],
    ['reading the workspace fails', { workspaces: [() => (stopNow(), new Error('late'))] }],
    ['looking for the service fails', { locations: [() => (stopNow(), new Error('late'))] }],
    [
      'the started service answers',
      { locations: [absent({ kind: 'no_record' }), () => (stopNow(), found())] },
    ],
  ])('an attempt stopped before %s leaves no trace', async (_moment, options) => {
    const bed = bench({ locations: [found()], ...options });
    stopNow = bed.supervisor.dispose;
    bed.supervisor.start();
    await bed.settle();
    expect(bed.sockets).toHaveLength(0);
    expect(bed.pendingTimers()).toBe(0);
    expect(bed.supervisor.snapshot().workspace).toBeNull();
    expect(['searching', 'starting']).toContain(bed.connection().kind);
  });

  it('a retry of an older attempt does nothing', async () => {
    const bed = bench({
      locations: [absent({ kind: 'refused', port: 4341, status: 401 }), found()],
    });
    bed.supervisor.start();
    await bed.settle();
    const stale = bed.timers[0];
    bed.supervisor.dispose();
    stale?.task();
    await bed.settle();
    expect(bed.sockets).toHaveLength(0);
  });
});
