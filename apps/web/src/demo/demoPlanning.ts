import { applyToPlan, emptyPlan, meetingSummaryOf, type WorkspaceState } from '@crowd-control/core';
import {
  connectedItemKey,
  type DomainEvent,
  type EventEnvelope,
  type PlannableItem,
  type PlanResponse,
  type TrackedHours,
  type WorkItem,
  type WorkSnapshot,
} from '@crowd-control/protocol';
import { ApiError } from '../api/errors.ts';
import type { PlanningApi } from '../api/planningClient.ts';
import { LOJA_PROJECT_ID } from './demoScript.ts';
import { demoDeletedEntries, demoHours } from './demoSources.ts';

const BAD_REQUEST = 400;
const CONNECTOR = 'skills-bridge';
const WORKED_MINUTES: Record<string, number> = { 'LOJA-31': 140, 'LOJA-32': 35 };
const TYPICAL = { minutes: 150, measuredItems: 4 };
const HOURS_CARD_SUFFIX = 'horas';

export interface DemoPlanningDependencies {
  log: () => EventEnvelope[];
  workspace: () => WorkspaceState;
  work: () => WorkSnapshot;
  record: (event: DomainEvent) => void;
  wait: (milliseconds: number) => Promise<void>;
  paceMs: number;
}

function itemOf(card: WorkItem): PlannableItem {
  const id = `tasks:${card.key}`;
  return {
    id,
    source: 'tasks',
    kind: 'task',
    reference: card.key,
    title: card.title,
    url: card.url,
    status: { raw: card.status, category: card.queue === 'todo' ? 'todo' : 'in_progress' },
    parentId: card.parentKey === null ? null : `tasks:${card.parentKey}`,
    updatedAt: card.updatedOn,
    due: null,
    boardKey: card.key,
    projectId: LOJA_PROJECT_ID,
    connector: CONNECTOR,
    key: connectedItemKey(LOJA_PROJECT_ID, CONNECTOR, id),
    workedMinutes: WORKED_MINUTES[card.key] ?? 0,
  };
}

export function createDemoPlanning(dependencies: DemoPlanningDependencies): PlanningApi {
  const { log, workspace, work, record, wait, paceMs } = dependencies;

  function hoursOf(key: string) {
    return demoHours(key, Date.now(), demoDeletedEntries(log()));
  }

  function loggedEntry(key: string, entryId: string, hoursCard: string): TrackedHours {
    const entry = hoursOf(key).entries.find((each) => each.id === entryId);
    if (!entry) {
      throw new ApiError(
        BAD_REQUEST,
        'refused',
        `o lançamento ${entryId} não está entre os seus lançamentos do card ${hoursCard}: nada foi apagado`,
      );
    }
    return entry;
  }

  function view(): PlanResponse {
    const snapshot = work();
    return {
      plan: log().reduce(applyToPlan, emptyPlan()),
      items: snapshot.items.map(itemOf),
      projects: Object.values(workspace().projects)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((project) => ({
          projectId: project.id,
          name: project.name,
          connectors:
            project.id === LOJA_PROJECT_ID
              ? [
                  {
                    id: CONNECTOR,
                    name: 'Skills do projeto',
                    capabilities: ['read', 'move', 'log_time'],
                    sources: [
                      { id: 'tasks', name: 'Board', state: snapshot.sources.tasks },
                      { id: 'code', name: 'Revisões', state: snapshot.sources.code },
                    ],
                    syncedAt: snapshot.collectedAt,
                  },
                ]
              : [],
          typical: project.id === LOJA_PROJECT_ID ? TYPICAL : null,
        })),
    };
  }

  return {
    plan: async () => {
      await wait(paceMs / 3);
      return view();
    },
    syncPlan: async () => {
      await wait(paceMs * 3);
      return view();
    },
    orderPlanDay: async (body) => {
      await wait(paceMs / 3);
      record({ type: 'plan.day_ordered', payload: body });
      return view();
    },
    estimatePlanItem: async (body) => {
      await wait(paceMs / 3);
      record({ type: 'plan.estimated', payload: body });
      return view();
    },
    meetingSummary: async (since) => {
      await wait(paceMs);
      const snapshot = work();
      return meetingSummaryOf({
        workspace: workspace(),
        events: log(),
        reviews: { [LOJA_PROJECT_ID]: snapshot.reviews },
        since,
        until: new Date().toISOString(),
      });
    },
    hoursCards: async (_projectId, key) => {
      await wait(paceMs);
      const card = work().items.find((item) => item.key === key);
      return {
        available: true,
        suggested: key,
        cards: [
          {
            id: key,
            name: `${key} - ${card?.title ?? key}`,
            status: card?.status ?? null,
            url: null,
          },
          {
            id: `${key}-${HOURS_CARD_SUFFIX}`,
            name: `${key} - ${card?.title ?? key} (rodada de revisão)`,
            status: 'revisão',
            url: null,
          },
        ],
        workedMinutes: WORKED_MINUTES[key] ?? 0,
        workedSince: null,
        problem: null,
      };
    },
    previewHours: async (_projectId, key, body) => {
      await wait(paceMs);
      return {
        previewId: `preview-${String(Date.now())}`,
        hoursCard: body.hoursCard,
        hours: body.hours,
        description: body.description.trim(),
        start: body.start,
        alreadyLogged: hoursOf(key).entries,
        canDelete: true,
      };
    },
    previewHoursDeletion: async (_projectId, key, entryId, body) => {
      await wait(paceMs);
      return {
        previewId: `deletion-${String(Date.now())}`,
        hoursCard: body.hoursCard,
        entry: loggedEntry(key, entryId, body.hoursCard),
      };
    },
    deleteHoursEntry: async (projectId, key, entryId) => {
      await wait(paceMs * 2);
      const entry = loggedEntry(key, entryId, key);
      record({
        type: 'hours.deleted',
        payload: {
          projectId,
          cardKey: key,
          hoursCard: key,
          entryId,
          at: entry.at,
          hours: entry.hours,
          description: entry.description,
          deleted: true,
        },
      });
      return { deleted: true, entry };
    },
    logHours: async (projectId, key, body) => {
      await wait(paceMs * 2);
      record({
        type: 'hours.logged',
        payload: {
          projectId,
          cardKey: key,
          hoursCard: body.hoursCard,
          hours: body.hours,
          description: body.description.trim(),
          logged: true,
        },
      });
      return {
        logged: true,
        entry: { at: body.start, hours: body.hours, description: body.description.trim() },
      };
    },
    suggestDestination: async (body) => {
      await wait(paceMs * 4);
      const projects = Object.values(workspace().projects);
      const asked = body.text.toLowerCase();
      const cited = projects.find((project) => asked.includes(project.name.toLowerCase()));
      return {
        projectId: cited?.id ?? null,
        reason: cited
          ? `O pedido cita ${cited.name}, e é lá que mora esse código.`
          : 'O pedido não cita nenhum projeto. Escolha o destino.',
        costUsd: 0.02,
      };
    },
  };
}
