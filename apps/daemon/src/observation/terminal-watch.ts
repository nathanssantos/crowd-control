import { resolve, sep } from 'node:path';
import type { TerminalSession, TerminalWait } from '@crowd-control/protocol';
import { oneLine } from './masked-text.ts';
import { type Observation, observationOf } from './hook-payload.ts';
import { type KnownProject, projectOfDirectory } from './project-of-directory.ts';

export const WAIT_BEFORE_CALLING_MS = 1000 * 10; // 10 s
const TICK_MS = 1000 * 15; // 15 s
const ACTIVITY_WORTH_RECORDING_MS = 1000 * 30; // 30 s
const TITLE_LOOKUP_EVERY_MS = 1000 * 60 * 2; // 2 min
const FORGET_AFTER_MS = 1000 * 60 * 60 * 24; // 24 h
const QUIET_AFTER_MS = 1000 * 60 * 30; // 30 min
const TITLE_LENGTH = 120;
const MAIN_AGENT = '';
const EVENTS_THAT_CONFIRM_THE_PROCESS = 2;
const TRANSCRIPT_SUFFIX = '.jsonl';

export interface TerminalWatchDependencies {
  projects: () => readonly KnownProject[];
  known: () => Readonly<Record<string, TerminalSession>>;
  drivenByThePanel: (terminalId: string) => boolean;
  record: (session: TerminalSession) => void;
  forget: (terminalId: string) => void;
  call: (projectId: string) => void;
  titleOf: (directory: string, terminalId: string) => Promise<string | null>;
  isAlive: (pid: number) => boolean;
  modifiedAt: (path: string) => number | null;
  transcriptsRoot: string;
  now: () => Date;
  later: (delayMs: number, task: () => void) => () => void;
}

export interface TerminalWatch {
  receive: (raw: unknown, pid: number | null) => void;
  tick: () => void;
  start: () => () => void;
  lastEventAt: () => string | null;
}

interface Followed {
  pid: number | null;
  timesSeen: number;
  transcriptPath: string | null;
  waits: Map<string, TerminalWait>;
  stopCalling: () => void;
  titleLookedUpAt: number;
}

const nothingToStop = () => undefined;

export function createTerminalWatch(dependencies: TerminalWatchDependencies): TerminalWatch {
  const { known, record, forget, now } = dependencies;
  const followed = new Map<string, Followed>();
  const ended = new Map<string, number>();
  let lastEventAt: string | null = null;

  function followedOf(terminalId: string): Followed {
    const existing = followed.get(terminalId);
    if (existing) return existing;
    const fresh: Followed = {
      pid: null,
      timesSeen: 0,
      transcriptPath: null,
      waits: new Map(),
      stopCalling: nothingToStop,
      titleLookedUpAt: 0,
    };
    followed.set(terminalId, fresh);
    return fresh;
  }

  function close(terminalId: string): void {
    followed.get(terminalId)?.stopCalling();
    followed.delete(terminalId);
    if (known()[terminalId]) forget(terminalId);
  }

  function rememberWhereItRuns(
    follow: Followed,
    observation: Observation,
    pid: number | null,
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

  function firstSight(observation: Observation): TerminalSession | null {
    const project = projectOfDirectory(observation.directory, dependencies.projects());
    if (!project) return null;
    const at = now().toISOString();
    return {
      id: observation.terminalId,
      projectId: project.id,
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

  function after(
    before: TerminalSession,
    observation: Observation,
    follow: Followed,
  ): TerminalSession {
    const { happened } = observation;
    const agentKey = observation.agentId ?? MAIN_AGENT;
    const session: TerminalSession = {
      ...before,
      title: observation.title ?? before.title,
      lastActivityAt: now().toISOString(),
    };
    const since = session.lastActivityAt;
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
      case 'asked':
        follow.waits.set(agentKey, { ...happened.asked, since });
        return withWaits(session, follow);
      case 'reminded':
        if (follow.waits.size === 0) {
          follow.waits.set(agentKey, {
            kind: 'other',
            toolName: null,
            text: happened.message,
            options: [],
            since,
          });
        }
        return withWaits(session, follow);
      case 'acted':
        follow.waits.delete(agentKey);
        return withWaits(
          session.state === 'unknown' ? { ...session, state: 'working' } : session,
          follow,
        );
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
      case 'ended':
        return session;
    }
  }

  function worthRecording(before: TerminalSession | undefined, next: TerminalSession): boolean {
    if (!before) return true;
    const same =
      JSON.stringify({ ...before, lastActivityAt: '' }) ===
      JSON.stringify({ ...next, lastActivityAt: '' });
    const moved = Date.parse(next.lastActivityAt) - Date.parse(before.lastActivityAt);
    return !same || moved >= ACTIVITY_WORTH_RECORDING_MS;
  }

  function callWhenItKeepsWaiting(session: TerminalSession, follow: Followed): void {
    follow.stopCalling();
    follow.stopCalling = dependencies.later(WAIT_BEFORE_CALLING_MS, () => {
      follow.stopCalling = nothingToStop;
      if (known()[session.id]?.waiting) dependencies.call(session.projectId);
    });
  }

  function lookUpTitle(session: TerminalSession, follow: Followed): void {
    if (now().getTime() - follow.titleLookedUpAt < TITLE_LOOKUP_EVERY_MS) return;
    follow.titleLookedUpAt = now().getTime();
    dependencies
      .titleOf(session.directory, session.id)
      .then((found) => {
        const current = known()[session.id];
        const title = found === null ? '' : oneLine(found, TITLE_LENGTH);
        if (current && title !== '' && title !== current.title) record({ ...current, title });
      })
      .catch(nothingToStop);
  }

  function receive(raw: unknown, pid: number | null): void {
    const observation = observationOf(raw);
    if (!observation) return;
    const { terminalId, happened } = observation;
    if (dependencies.drivenByThePanel(terminalId)) return;
    lastEventAt = now().toISOString();
    if (happened.kind === 'ended') {
      ended.set(terminalId, now().getTime());
      close(terminalId);
      return;
    }
    if (happened.kind === 'started' || happened.kind === 'prompted') ended.delete(terminalId);
    else if (ended.has(terminalId)) return;
    const before = known()[terminalId];
    const start = before ?? firstSight(observation);
    if (!start) return;
    const follow = followedOf(terminalId);
    rememberWhereItRuns(follow, observation, pid);
    const next = after(start, observation, follow);
    const startedWaiting = next.waiting !== null && before?.waiting == null;
    if (next.waiting === null) {
      follow.stopCalling();
      follow.stopCalling = nothingToStop;
    }
    if (worthRecording(before, next)) record(next);
    if (startedWaiting) callWhenItKeepsWaiting(next, follow);
    if (happened.kind === 'finished' || happened.kind === 'started') lookUpTitle(next, follow);
  }

  function processIsGone(follow: Followed | undefined): boolean {
    if (!follow?.pid || follow.timesSeen < EVENTS_THAT_CONFIRM_THE_PROCESS) return false;
    return !dependencies.isAlive(follow.pid);
  }

  function activityOf(session: TerminalSession, follow: Followed | undefined): number {
    const recorded = Date.parse(session.lastActivityAt);
    const written = follow?.transcriptPath ? dependencies.modifiedAt(follow.transcriptPath) : null;
    return Math.max(recorded, written ?? 0);
  }

  function tick(): void {
    const time = now().getTime();
    for (const [terminalId, endedAt] of ended) {
      if (time - endedAt >= FORGET_AFTER_MS) ended.delete(terminalId);
    }
    for (const session of Object.values(known())) {
      const follow = followed.get(session.id);
      const lastActivity = activityOf(session, follow);
      if (processIsGone(follow) || time - lastActivity >= FORGET_AFTER_MS) {
        close(session.id);
        continue;
      }
      const confirmed = (follow?.timesSeen ?? 0) >= EVENTS_THAT_CONFIRM_THE_PROCESS;
      const quiet = !confirmed && time - lastActivity >= QUIET_AFTER_MS;
      const next: TerminalSession = {
        ...session,
        lastActivityAt: new Date(lastActivity).toISOString(),
        ...(quiet && session.state !== 'idle' && session.state !== 'failed'
          ? { state: 'unknown', waiting: null }
          : {}),
      };
      if (worthRecording(session, next)) record(next);
    }
  }

  function nobodyWatchedSince(): void {
    for (const session of Object.values(known())) {
      record({ ...session, state: 'unknown', waiting: null, agents: [] });
    }
    tick();
  }

  return {
    receive,
    tick,
    lastEventAt: () => lastEventAt,
    start() {
      nobodyWatchedSince();
      const timer = setInterval(tick, TICK_MS);
      timer.unref();
      return () => {
        clearInterval(timer);
        for (const follow of followed.values()) follow.stopCalling();
      };
    },
  };
}
