import { resolve, sep } from 'node:path';
import {
  type TerminalSession,
  type TerminalWait,
  type WaitEnd,
  waitKindOf,
} from '@crowd-control/protocol';
import { type ClaudePresence, runsNoTurn } from './claude-presence.ts';
import type { PermissionAnswer } from './permission-answer.ts';
import { type Happened, type Observation, observationOf } from './hook-payload.ts';
import { type KnownProject, projectOfDirectory } from './project-of-directory.ts';

export const WAIT_BEFORE_CALLING_MS = 1000 * 10; // 10 s
const TICK_MS = 1000 * 15; // 15 s
const PRESENCE_CHECK_MS = 250;
export const IDLE_WITHOUT_A_HOOK_WAIT_MS = 2000;
export const ANSWERED_PROMPT_SETTLE_MS = 250;
const BUSY = 'busy';
const ACTIVITY_WORTH_RECORDING_MS = 1000 * 30; // 30 s
const FORGET_AFTER_MS = 1000 * 60 * 60 * 24; // 24 h
const QUIET_AFTER_MS = 1000 * 60 * 30; // 30 min
const MAIN_AGENT = '';
const EVENTS_THAT_CONFIRM_THE_PROCESS = 2;
const TRANSCRIPT_SUFFIX = '.jsonl';

export interface TerminalWatchDependencies {
  projects: () => readonly KnownProject[];
  known: () => Readonly<Record<string, TerminalSession>>;
  record: (session: TerminalSession) => void;
  forget: (terminalId: string) => void;
  call: (session: TerminalSession) => void;
  turnEnded: (session: TerminalSession) => void;
  accountOf: (configDirectory: string | null) => string | null;
  isAlive: (pid: number) => boolean;
  modifiedAt: (path: string) => number | null;
  transcriptsRoot: string;
  now: () => Date;
  later: (delayMs: number, task: () => void) => () => void;
  presenceOf?: (place: {
    configDirectory: string | null;
    pid: number;
    sessionId: string;
  }) => ClaudePresence | null;
  answerOf?: (
    transcriptPath: string,
    wait: { since: string; toolName: string | null },
  ) => PermissionAnswer | null;
}

export interface ProcessOfHook {
  pid: number | null;
  configDirectory: string | null;
  termProgram: string | null;
}

export interface TerminalWatch {
  receive: (raw: unknown, process: ProcessOfHook) => void;
  listen: (listener: (raw: unknown) => void) => () => void;
  tick: () => void;
  checkPresence: () => void;
  start: () => () => void;
  lastEventAt: () => string | null;
}

interface Followed {
  pid: number | null;
  lastHookAt: number;
  timesSeen: number;
  transcriptPath: string | null;
  waits: Map<string, TerminalWait>;
  stopCalling: () => void;
}

const nothingToStop = () => undefined;

interface WatchState {
  dependencies: TerminalWatchDependencies;
  followed: Map<string, Followed>;
  ended: Map<string, number>;
  listeners: Set<(raw: unknown) => void>;
  lastEventAt: string | null;
}

interface AfterContext {
  session: TerminalSession;
  follow: Followed;
  agentKey: string;
  since: string;
}

function followedOf({ followed }: WatchState, terminalId: string): Followed {
  const existing = followed.get(terminalId);
  if (existing) return existing;
  const fresh: Followed = {
    pid: null,
    lastHookAt: 0,
    timesSeen: 0,
    transcriptPath: null,
    waits: new Map(),
    stopCalling: nothingToStop,
  };
  followed.set(terminalId, fresh);
  return fresh;
}

function close({ dependencies, followed }: WatchState, terminalId: string): void {
  followed.get(terminalId)?.stopCalling();
  followed.delete(terminalId);
  if (dependencies.known()[terminalId]) dependencies.forget(terminalId);
}

function rememberWhereItRuns(
  { dependencies, follow }: { dependencies: TerminalWatchDependencies; follow: Followed },
  { observation, pid }: { observation: Observation; pid: number | null },
): void {
  if (pid !== null) {
    follow.timesSeen = follow.pid === pid ? follow.timesSeen + 1 : 1;
    follow.pid = pid;
  }
  const path = observation.transcriptPath;
  if (path === null) return;
  const inside = resolve(path).startsWith(resolve(dependencies.transcriptsRoot) + sep);
  if (inside && path.endsWith(TRANSCRIPT_SUFFIX)) follow.transcriptPath = resolve(path);
}

function projectIdOf(dependencies: TerminalWatchDependencies, directory: string): string | null {
  return projectOfDirectory(directory, dependencies.projects())?.id ?? null;
}

function firstSight(
  dependencies: TerminalWatchDependencies,
  observation: Observation,
): TerminalSession {
  const at = dependencies.now().toISOString();
  return {
    id: observation.terminalId,
    projectId: projectIdOf(dependencies, observation.directory),
    directory: observation.directory,
    title: null,
    state: 'unknown',
    waiting: null,
    agents: [],
    startedAt: at,
    lastActivityAt: at,
  };
}

function earliestWait(follow: Followed): TerminalWait | null {
  return [...follow.waits.values()].sort((a, b) => a.since.localeCompare(b.since)).at(0) ?? null;
}

function withWaits(session: TerminalSession, follow: Followed): TerminalSession {
  const waiting = earliestWait(follow);
  if (waiting) return { ...session, waiting, state: 'waiting' };
  return {
    ...session,
    waiting: null,
    state: session.state === 'waiting' ? 'working' : session.state,
  };
}

function afterTurnEvent(
  { session, follow }: AfterContext,
  happened: Happened,
): TerminalSession | null {
  switch (happened.kind) {
    case 'started':
      return session.state === 'unknown' ? { ...session, state: 'idle' } : session;
    case 'prompted':
      follow.waits.clear();
      return {
        ...session,
        title: session.title ?? happened.title,
        waiting: null,
        state: 'working',
      };
    case 'went_idle':
      follow.waits.clear();
      return { ...session, waiting: null, state: 'idle' };
    case 'finished':
      follow.waits.delete(MAIN_AGENT);
      return withWaits(
        {
          ...session,
          waiting: null,
          state: happened.failed ? 'failed' : 'idle',
          agents: happened.nothingInBackground ? [] : session.agents,
        },
        follow,
      );
    case 'ended':
      return session;
    default:
      return null;
  }
}

function remindedWait(
  { message, asks }: { message: string; asks: TerminalWait['kind'] },
  since: string,
): TerminalWait {
  return { kind: asks, toolName: null, text: message, options: [], since };
}

function afterWorkEvent(context: AfterContext, happened: Happened): TerminalSession {
  const { session, follow, agentKey, since } = context;
  switch (happened.kind) {
    case 'asked':
      follow.waits.set(agentKey, { ...happened.asked, since });
      return withWaits(session, follow);
    case 'reminded':
      if (follow.waits.size === 0) follow.waits.set(agentKey, remindedWait(happened, since));
      return withWaits(session, follow);
    case 'acted':
      follow.waits.delete(agentKey);
      return withWaits(
        session.state === 'unknown' ? { ...session, state: 'working' } : session,
        follow,
      );
    case 'agent_started':
      return {
        ...session,
        agents: [
          ...session.agents.filter((agent) => agent.id !== happened.agentId),
          { id: happened.agentId, agentType: happened.agentType },
        ],
      };
    case 'agent_stopped':
      follow.waits.delete(happened.agentId);
      return withWaits(
        { ...session, agents: session.agents.filter((agent) => agent.id !== happened.agentId) },
        follow,
      );
    default:
      return session;
  }
}

function after(
  { dependencies, follow }: { dependencies: TerminalWatchDependencies; follow: Followed },
  { before, observation }: { before: TerminalSession; observation: Observation },
): TerminalSession {
  const session: TerminalSession = {
    ...before,
    title: observation.title ?? before.title,
    lastActivityAt: dependencies.now().toISOString(),
  };
  const context: AfterContext = {
    session,
    follow,
    agentKey: observation.agentId ?? MAIN_AGENT,
    since: session.lastActivityAt,
  };
  return (
    afterTurnEvent(context, observation.happened) ?? afterWorkEvent(context, observation.happened)
  );
}

function worthRecording(before: TerminalSession | undefined, next: TerminalSession): boolean {
  if (!before) return true;
  const same =
    JSON.stringify({ ...before, lastActivityAt: '' }) ===
    JSON.stringify({ ...next, lastActivityAt: '' });
  const moved = Date.parse(next.lastActivityAt) - Date.parse(before.lastActivityAt);
  return !same || moved >= ACTIVITY_WORTH_RECORDING_MS;
}

function callWhenItKeepsWaiting(
  watch: WatchState,
  { session, follow }: { session: TerminalSession; follow: Followed },
): void {
  const { dependencies } = watch;
  follow.stopCalling();
  follow.stopCalling = dependencies.later(WAIT_BEFORE_CALLING_MS, () => {
    follow.stopCalling = nothingToStop;
    const before = dependencies.known()[session.id];
    if (before) settleByPresence(watch, before);
    const current = dependencies.known()[session.id];
    if (current?.waiting) dependencies.call(current);
  });
}

const FOLLOWED_BY_A_HOOK: ReadonlySet<TerminalSession['state']> = new Set(['working', 'waiting']);

function answerTo(
  watch: WatchState,
  { session, wait }: { session: TerminalSession; wait: TerminalWait },
) {
  const path = watch.followed.get(session.id)?.transcriptPath ?? null;
  if (path === null || !watch.dependencies.answerOf) return null;
  return watch.dependencies.answerOf(path, { since: wait.since, toolName: wait.toolName });
}

function endedWait(
  watch: WatchState,
  { wait, outcome }: { wait: TerminalWait; outcome: WaitEnd['outcome'] },
): WaitEnd {
  return { kind: waitKindOf(wait), outcome, at: watch.dependencies.now().toISOString() };
}

function withWaitEnded(
  watch: WatchState,
  {
    before,
    next,
    answered,
  }: { before: TerminalWait | null; next: TerminalSession; answered: boolean },
): TerminalSession {
  if (before === null || next.waiting?.since === before.since) return next;
  const outcome = answered
    ? (answerTo(watch, { session: next, wait: before }) ?? 'allowed')
    : 'left';
  return { ...next, waitEnded: endedWait(watch, { wait: before, outcome }) };
}

function presenceOf(watch: WatchState, session: TerminalSession): ClaudePresence | null {
  const { dependencies } = watch;
  const pid = watch.followed.get(session.id)?.pid ?? null;
  if (!FOLLOWED_BY_A_HOOK.has(session.state) || pid === null || !dependencies.presenceOf) {
    return null;
  }
  return dependencies.presenceOf({
    configDirectory: session.configDirectory ?? null,
    pid,
    sessionId: session.id,
  });
}

function idleWithoutAHook(
  watch: WatchState,
  { session, presence }: { session: TerminalSession; presence: ClaudePresence },
): boolean {
  if (!runsNoTurn(presence)) return false;
  const lastHookAt = watch.followed.get(session.id)?.lastHookAt ?? 0;
  const settledFor = watch.dependencies.now().getTime() - presence.changedAt;
  return presence.changedAt >= lastHookAt && settledFor >= IDLE_WITHOUT_A_HOOK_WAIT_MS;
}

function promptAnswered(
  watch: WatchState,
  { session, presence }: { session: TerminalSession; presence: ClaudePresence },
): boolean {
  const { waiting } = session;
  if (waiting === null || presence.status !== BUSY) return false;
  const settledFor = watch.dependencies.now().getTime() - presence.changedAt;
  return presence.changedAt >= Date.parse(waiting.since) && settledFor >= ANSWERED_PROMPT_SETTLE_MS;
}

function settled(
  watch: WatchState,
  {
    session,
    state,
    outcome,
  }: { session: TerminalSession; state: TerminalSession['state']; outcome: WaitEnd['outcome'] },
): void {
  const follow = watch.followed.get(session.id);
  follow?.waits.clear();
  follow?.stopCalling();
  if (follow) follow.stopCalling = nothingToStop;
  const { waiting } = session;
  const waitEnded =
    waiting === null ? session.waitEnded : endedWait(watch, { wait: waiting, outcome });
  watch.dependencies.record({
    ...session,
    state,
    waiting: null,
    ...(waitEnded ? { waitEnded } : {}),
  });
}

function settleByPresence(watch: WatchState, session: TerminalSession): void {
  const presence = presenceOf(watch, session);
  if (presence === null) return;
  if (idleWithoutAHook(watch, { session, presence })) {
    settled(watch, { session, state: 'idle', outcome: 'left' });
  } else if (promptAnswered(watch, { session, presence })) {
    const answer = session.waiting ? answerTo(watch, { session, wait: session.waiting }) : null;
    settled(watch, { session, state: 'working', outcome: answer ?? 'allowed' });
  }
}

function checkPresence(watch: WatchState): void {
  for (const session of Object.values(watch.dependencies.known())) {
    settleByPresence(watch, session);
  }
}

function withProcess(
  { dependencies, follow }: { dependencies: TerminalWatchDependencies; follow: Followed },
  { session, process }: { session: TerminalSession; process: ProcessOfHook },
): TerminalSession {
  return {
    ...session,
    projectId: session.projectId ?? projectIdOf(dependencies, session.directory),
    pid: follow.pid,
    configDirectory: process.configDirectory,
    accountId: dependencies.accountOf(process.configDirectory),
    termProgram: process.termProgram,
  };
}

function skipsAfterEnd(watch: WatchState, observation: Observation): boolean {
  const { terminalId, happened } = observation;
  if (happened.kind === 'ended') {
    watch.ended.set(terminalId, watch.dependencies.now().getTime());
    close(watch, terminalId);
    return true;
  }
  if (happened.kind === 'started' || happened.kind === 'prompted') {
    watch.ended.delete(terminalId);
    return false;
  }
  return watch.ended.has(terminalId);
}

function followObservation(
  watch: WatchState,
  { observation, process }: { observation: Observation; process: ProcessOfHook },
): void {
  const { dependencies } = watch;
  const { terminalId, happened } = observation;
  const before = dependencies.known()[terminalId];
  const start = before ?? firstSight(dependencies, observation);
  const followed = followedOf(watch, terminalId);
  followed.lastHookAt = dependencies.now().getTime();
  const parts = { dependencies, follow: followed };
  rememberWhereItRuns(parts, { observation, pid: process.pid });
  const followedNext = withProcess(parts, {
    session: after(parts, { before: start, observation }),
    process,
  });
  const next = withWaitEnded(watch, {
    before: before?.waiting ?? null,
    next: followedNext,
    answered: happened.kind === 'acted',
  });
  const startedWaiting = next.waiting !== null && before?.waiting == null;
  if (next.waiting === null) {
    followed.stopCalling();
    followed.stopCalling = nothingToStop;
  }
  if (worthRecording(before, next)) dependencies.record(next);
  if (startedWaiting) callWhenItKeepsWaiting(watch, { session: next, follow: followed });
  if (happened.kind === 'finished') dependencies.turnEnded(next);
}

function receive(
  watch: WatchState,
  { raw, process }: { raw: unknown; process: ProcessOfHook },
): void {
  const observation = observationOf(raw);
  if (!observation) return;
  for (const listener of watch.listeners) listener(raw);
  watch.lastEventAt = watch.dependencies.now().toISOString();
  if (skipsAfterEnd(watch, observation)) return;
  followObservation(watch, { observation, process });
}

function processIsGone(
  dependencies: TerminalWatchDependencies,
  follow: Followed | undefined,
): boolean {
  if (!follow?.pid || follow.timesSeen < EVENTS_THAT_CONFIRM_THE_PROCESS) return false;
  return !dependencies.isAlive(follow.pid);
}

function activityOf(
  dependencies: TerminalWatchDependencies,
  { session, follow }: { session: TerminalSession; follow: Followed | undefined },
): number {
  const recorded = Date.parse(session.lastActivityAt);
  const written = follow?.transcriptPath ? dependencies.modifiedAt(follow.transcriptPath) : null;
  return Math.max(recorded, written ?? 0);
}

function quietSession(
  session: TerminalSession,
  { follow, quietFor }: { follow: Followed | undefined; quietFor: number },
): Partial<TerminalSession> {
  const confirmed = (follow?.timesSeen ?? 0) >= EVENTS_THAT_CONFIRM_THE_PROCESS;
  const quiet = !confirmed && quietFor >= QUIET_AFTER_MS;
  return quiet && session.state !== 'idle' && session.state !== 'failed'
    ? { state: 'unknown', waiting: null }
    : {};
}

function tick(watch: WatchState): void {
  const { dependencies, ended, followed } = watch;
  const time = dependencies.now().getTime();
  for (const [terminalId, endedAt] of ended) {
    if (time - endedAt >= FORGET_AFTER_MS) ended.delete(terminalId);
  }
  for (const session of Object.values(dependencies.known())) {
    const follow = followed.get(session.id);
    const lastActivity = activityOf(dependencies, { session, follow });
    if (processIsGone(dependencies, follow) || time - lastActivity >= FORGET_AFTER_MS) {
      close(watch, session.id);
      continue;
    }
    const next: TerminalSession = {
      ...session,
      lastActivityAt: new Date(lastActivity).toISOString(),
      ...quietSession(session, { follow, quietFor: time - lastActivity }),
    };
    if (worthRecording(session, next)) dependencies.record(next);
  }
}

function nobodyWatchedSince(watch: WatchState): void {
  for (const session of Object.values(watch.dependencies.known())) {
    watch.dependencies.record({ ...session, state: 'unknown', waiting: null, agents: [] });
  }
  tick(watch);
}

export function createTerminalWatch(dependencies: TerminalWatchDependencies): TerminalWatch {
  const watch: WatchState = {
    dependencies,
    followed: new Map(),
    ended: new Map(),
    listeners: new Set(),
    lastEventAt: null,
  };
  return {
    receive: (raw, process) => {
      receive(watch, { raw, process });
    },
    listen: (listener) => {
      watch.listeners.add(listener);
      return () => {
        watch.listeners.delete(listener);
      };
    },
    tick: () => {
      tick(watch);
    },
    checkPresence: () => {
      checkPresence(watch);
    },
    lastEventAt: () => watch.lastEventAt,
    start() {
      nobodyWatchedSince(watch);
      const timer = setInterval(() => {
        tick(watch);
      }, TICK_MS);
      timer.unref();
      const presenceTimer = setInterval(() => {
        checkPresence(watch);
      }, PRESENCE_CHECK_MS);
      presenceTimer.unref();
      return () => {
        clearInterval(timer);
        clearInterval(presenceTimer);
        for (const followed of watch.followed.values()) followed.stopCalling();
      };
    },
  };
}

export function receivingOnlyWhileStarted(watch: TerminalWatch): TerminalWatch {
  let started = false;
  return {
    ...watch,
    receive: (raw, process) => {
      if (started) watch.receive(raw, process);
    },
    start: () => {
      started = true;
      const stop = watch.start();
      return () => {
        started = false;
        stop();
      };
    },
  };
}
