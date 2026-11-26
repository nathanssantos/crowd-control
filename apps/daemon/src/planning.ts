import {
  applyToPlan,
  emptyPlan,
  type ProjectView,
  sessionsCiting,
  typicalWork,
  type WorkedTurn,
  workedMinutes,
  type WorkspaceState,
} from '@crowd-control/core';
import {
  type EstimatePlanItemBody,
  type OrderPlanDayBody,
  type PlannableItem,
  type PlannedProject,
  type PlanResponse,
  type PlanState,
  type ProjectSources,
  WORKSPACE_STREAM,
} from '@crowd-control/protocol';
import type { EventStore } from './event-store.ts';
import { Refused, type WorkspaceEvent } from './session-manager.ts';
import type { SourceRegistry } from './sources.ts';

export interface PlanningManager {
  snapshot: () => Pick<WorkspaceState, 'projects' | 'requests'>;
  workedTurnsOf: (sessionIds: string[]) => WorkedTurn[];
  recordWorkspaceEvent: (event: WorkspaceEvent) => void;
}

export interface PlanningOptions {
  store: Pick<EventStore, 'readStream'>;
  manager: PlanningManager;
  sources: SourceRegistry;
}

export interface Planning {
  view: () => PlanResponse;
  sync: () => Promise<PlanResponse>;
  orderDay: (body: OrderPlanDayBody) => PlanResponse;
  estimate: (body: EstimatePlanItemBody) => PlanResponse;
  workedMinutesOf: (
    projectId: string,
    reference: string,
    url: string | null,
    since: string | null,
  ) => number;
}

export function createPlanning({ store, manager, sources }: PlanningOptions): Planning {
  let plan = emptyPlan();
  let folded = 0;

  function currentPlan(): PlanState {
    for (const event of store.readStream(WORKSPACE_STREAM, folded)) {
      plan = applyToPlan(plan, event);
      folded = event.id;
    }
    return plan;
  }

  function projects(): ProjectView[] {
    return Object.values(manager.snapshot().projects).sort((a, b) => a.name.localeCompare(b.name));
  }

  function workedMinutesOf(
    projectId: string,
    reference: string,
    url: string | null,
    since: string | null,
  ): number {
    const citing = sessionsCiting(manager.snapshot().requests, { projectId, key: reference, url });
    return workedMinutes(manager.workedTurnsOf(citing.map((session) => session.sessionId)), since);
  }

  function viewOf(read: ProjectSources[]): PlanResponse {
    const named = new Map(projects().map((project) => [project.id, project.name]));
    const items: PlannableItem[] = read.flatMap((project) =>
      project.items.map((item) => ({
        ...item,
        workedMinutes: workedMinutesOf(project.projectId, item.reference, item.url, null),
      })),
    );
    const planned: PlannedProject[] = read.map((project) => ({
      projectId: project.projectId,
      name: named.get(project.projectId) ?? project.projectId,
      connectors: project.connectors,
      typical: typicalWork(
        items
          .filter((item) => item.projectId === project.projectId && item.kind === 'task')
          .map((item) => item.workedMinutes),
      ),
    }));
    return { plan: currentPlan(), items, projects: planned };
  }

  function requireKnownKeys(keys: string[]): void {
    const known = projects().map((project) => `${project.id}/`);
    const stray = keys.filter((key) => !known.some((prefix) => key.startsWith(prefix)));
    if (stray.length > 0) throw new Refused('These items do not belong to a registered project.');
  }

  function view(): PlanResponse {
    return viewOf(projects().map((project) => sources.latest(project.id, project.path)));
  }

  return {
    view,
    async sync() {
      return viewOf(
        await Promise.all(projects().map((project) => sources.sync(project.id, project.path))),
      );
    },
    orderDay(body) {
      requireKnownKeys(body.itemKeys);
      manager.recordWorkspaceEvent({ type: 'plan.day_ordered', payload: body });
      return view();
    },
    estimate(body) {
      requireKnownKeys([body.itemKey]);
      manager.recordWorkspaceEvent({ type: 'plan.estimated', payload: body });
      return view();
    },
    workedMinutesOf,
  };
}
