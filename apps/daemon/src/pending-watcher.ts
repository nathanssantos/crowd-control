import { loopName, loopStatus, loopWaitsForPerson, openLoopQuestions } from '@crowd-control/core';
import {
  DEFAULT_SOURCE_WATCH_MINUTES,
  featureIsOn,
  type FinishedLoop,
  type LoopSummary,
  type Pending,
  type PendingSource,
  type Project,
  type WorkSourceState,
} from '@crowd-control/protocol';
import type { LoopReader } from './loops.ts';
import type { WorkReader } from './work.ts';
import type { WorkspaceManager } from './workspace-manager.ts';

const TICK_MS = 1000 * 60; // 1 min
const FIRST_TICK_MS = 1000 * 5; // 5 s
const MINUTE_MS = 1000 * 60; // 1 min
const COLLECTED_SOURCES: readonly PendingSource[] = ['code', 'tasks'];
const FINISH_WORTH_TELLING_MS = 1000 * 60 * 10; // 10 min

export interface PendingWatcherDependencies {
  manager: Pick<
    WorkspaceManager,
    'snapshot' | 'recordPendings' | 'finishedLoop' | 'recordLoopFinished'
  >;
  work: WorkReader;
  loops: LoopReader;
  now: () => Date;
}

export interface PendingWatcher {
  check: (projectId: string, options: { collect: boolean }) => Promise<Pending[]>;
  tick: () => Promise<void>;
  start: () => () => void;
}

type Watching = PendingWatcherDependencies;

interface ProjectPendings {
  project: Project;
  previous: Pending[];
}

interface ProjectLoops {
  project: Project;
  loopsNow: LoopSummary[];
}

function failed({
  projectId,
  source,
  message,
}: {
  projectId: string;
  source: PendingSource;
  message: string;
}): Pending {
  return {
    id: `${source}:source_failed`,
    projectId,
    source,
    kind: 'source_failed',
    reference: source,
    title: message,
    url: null,
    count: null,
    detail: null,
    stale: false,
  };
}

function keptAsStale(previous: Pending[], source: PendingSource): Pending[] {
  return previous
    .filter((pending) => pending.source === source && pending.kind !== 'source_failed')
    .map((pending) => ({ ...pending, stale: true }));
}

async function fromSources(
  { work }: Watching,
  { project, previous }: ProjectPendings,
): Promise<Pending[]> {
  try {
    const { snapshot } = await work.refresh(project.path);
    if (!snapshot) return [];
    const found = (snapshot.pendings ?? []).map((pending) => ({
      ...pending,
      projectId: project.id,
      stale: false,
    }));
    const states: Record<string, WorkSourceState> = snapshot.sources;
    const outOfReach = COLLECTED_SOURCES.flatMap((source) => {
      const state = states[source];
      return state?.state === 'error'
        ? [
            ...keptAsStale(previous, source),
            failed({ projectId: project.id, source, message: state.message }),
          ]
        : [];
    });
    return [...found, ...outOfReach];
  } catch (error) {
    const message = error instanceof Error ? error.message : 'the collection failed';
    return COLLECTED_SOURCES.flatMap((source) => [
      ...keptAsStale(previous, source),
      failed({ projectId: project.id, source, message }),
    ]);
  }
}

async function pausedLoops(
  { loops, now }: Watching,
  { project, loopsNow }: ProjectLoops,
): Promise<Pending[]> {
  const paused = loopsNow.filter((loop) => loopWaitsForPerson(loop, now()));
  return Promise.all(
    paused.map(async (loop): Promise<Pending> => {
      const ledger = await loops.read({ projectPath: project.path, scope: loop.scope });
      const open = openLoopQuestions(ledger);
      return {
        id: `loops:loop_paused:${loop.scope}`,
        projectId: project.id,
        source: 'loops',
        kind: 'loop_paused',
        reference: loop.scope,
        title: loopName(loop),
        url: null,
        count: open.length > 0 ? open.length : null,
        detail: open[0]?.text ?? null,
        stale: false,
      };
    }),
  );
}

async function recordFinish(
  { manager, loops, now }: Watching,
  { project, loop }: { project: Project; loop: LoopSummary },
): Promise<void> {
  const changedMsAgo = now().getTime() - Date.parse(loop.updatedAt);
  const recent = changedMsAgo < FINISH_WORTH_TELLING_MS;
  if (!recent) return;
  const ledger = await loops.read({ projectPath: project.path, scope: loop.scope });
  const known = manager.finishedLoop(project.id, loop.scope);
  const sameEnd = known !== null && known.endedAt === ledger.endedAt;
  if (sameEnd && (known.reportUrl !== null || loop.reportUrl === null)) return;
  manager.recordLoopFinished({
    projectId: project.id,
    scope: loop.scope,
    title: loop.title,
    reportUrl: loop.reportUrl,
    counts: loop.counts,
    startedAt: ledger.startedAt,
    endedAt: ledger.endedAt,
  });
}

function finishedPending(loop: FinishedLoop): Pending {
  return {
    id: `loops:loop_finished:${loop.scope}`,
    projectId: loop.projectId,
    source: 'loops',
    kind: 'loop_finished',
    reference: loop.scope,
    title: loopName(loop),
    url: loop.reportUrl,
    count: null,
    detail: null,
    stale: false,
  };
}

async function finishedLoops(
  watching: Watching,
  { project, loopsNow }: ProjectLoops,
): Promise<Pending[]> {
  const { manager, now } = watching;
  const done = loopsNow.filter((loop) => loopStatus(loop, now()).kind === 'done');
  for (const loop of done) await recordFinish(watching, { project, loop });
  return done.flatMap((loop) => {
    const finished = manager.finishedLoop(project.id, loop.scope);
    return finished ? [finishedPending(finished)] : [];
  });
}

async function fromLoops(
  watching: Watching,
  { project, previous }: ProjectPendings,
): Promise<Pending[]> {
  try {
    const listing = await watching.loops.list(project.path);
    return [
      ...(await pausedLoops(watching, { project, loopsNow: listing.loops })),
      ...(await finishedLoops(watching, { project, loopsNow: listing.loops })),
    ];
  } catch (error) {
    const message = error instanceof Error ? error.message : 'the loops could not be read';
    return [
      ...keptAsStale(previous, 'loops'),
      failed({ projectId: project.id, source: 'loops', message }),
    ];
  }
}

function collectionDue(
  {
    now,
    collectedAt,
    minutes,
  }: { now: () => Date; collectedAt: Map<string, number>; minutes: number },
  projectId: string,
): boolean {
  const last = collectedAt.get(projectId);
  return minutes > 0 && (last === undefined || now().getTime() - last >= minutes * MINUTE_MS);
}

function startTicking(tick: () => Promise<void>): () => void {
  const quietly = () => {
    void tick().catch(() => undefined);
  };
  const first = setTimeout(quietly, FIRST_TICK_MS);
  const regular = setInterval(quietly, TICK_MS);
  first.unref();
  regular.unref();
  return () => {
    clearTimeout(first);
    clearInterval(regular);
  };
}

export function createPendingWatcher(dependencies: PendingWatcherDependencies): PendingWatcher {
  const { manager, now } = dependencies;
  const checking = new Map<string, Promise<Pending[]>>();
  const collectedAt = new Map<string, number>();

  async function checkNow(project: Project, collect: boolean): Promise<Pending[]> {
    const previous = manager.snapshot().pendings[project.id] ?? [];
    const sources = collect
      ? await fromSources(dependencies, { project, previous })
      : previous.filter((pending) => pending.source !== 'loops');
    if (collect) collectedAt.set(project.id, now().getTime());
    const pendings = [...sources, ...(await fromLoops(dependencies, { project, previous }))];
    if (manager.snapshot().projects[project.id]) manager.recordPendings(project.id, pendings);
    return pendings;
  }

  function check(projectId: string, options: { collect: boolean }): Promise<Pending[]> {
    const project = manager.snapshot().projects[projectId];
    if (!project) return Promise.resolve([]);
    const running = checking.get(projectId);
    if (running) return running;
    const started = checkNow(project, options.collect).finally(() => {
      checking.delete(projectId);
    });
    checking.set(projectId, started);
    return started;
  }

  async function tick(): Promise<void> {
    const state = manager.snapshot();
    const minutes = featureIsOn(state.settings, 'needsYou')
      ? (state.settings.sourceWatchMinutes ?? DEFAULT_SOURCE_WATCH_MINUTES)
      : 0;
    await Promise.all(
      Object.values(state.projects).map((project) =>
        check(project.id, { collect: collectionDue({ now, collectedAt, minutes }, project.id) }),
      ),
    );
  }

  return { check, tick, start: () => startTicking(tick) };
}
