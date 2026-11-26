import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { AgentRuntime } from '@crowd-control/agent-runtime';
import type { Connector } from '@crowd-control/connector-kit';
import { meetingSummaryOf } from '@crowd-control/core';
import {
  API_PREFIX,
  deleteHoursBodySchema,
  estimatePlanItemBodySchema,
  type EventType,
  hoursDeletionBodySchema,
  hoursEntryBodySchema,
  logHoursBodySchema,
  type MeetingSummary,
  orderPlanDayBodySchema,
  triageBodySchema,
} from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { boardOptions, createBoard } from './board.ts';
import type { DaemonConfig } from './config.ts';
import { createHours, hoursOptions } from './hours.ts';
import type { EventStore } from './event-store.ts';
import { createPlanning } from './planning.ts';
import type { SessionManager } from './session-manager.ts';
import { createSourceRegistry, daemonConnectors } from './sources.ts';
import { createTriage } from './triage.ts';
import type { WorkReader } from './work.ts';

const LONGEST_SUMMARY_DAYS = 31;
const DAY_MS = 1000 * 60 * 60 * 24; // 24 h
const MOVED_EVENTS: EventType[] = [
  'board.card_moved',
  'request.state_changed',
  'loop.finished',
  'hours.logged',
];
const summaryQuerySchema = z.object({ since: z.iso.datetime() });
const TRIAGE_BODY_LIMIT = 120 * 1024 * 1024; // 120 MB
const TRIAGE_FOLDER = 'triage';

interface OfProject {
  Params: { projectId: string };
}

interface OfCard {
  Params: { projectId: string; key: string };
}

interface OfTimeEntry {
  Params: { projectId: string; key: string; entryId: string };
}

export interface PlanningRoutesDependencies {
  config: DaemonConfig;
  work: WorkReader;
  manager: SessionManager;
  store: EventStore;
  connectors?: Connector[];
  now?: () => Date;
  runtime?: AgentRuntime;
}

export function registerPlanningRoutes(
  server: FastifyInstance,
  {
    config,
    work,
    manager,
    store,
    connectors,
    runtime,
    now = () => new Date(),
  }: PlanningRoutesDependencies,
): void {
  const sources = createSourceRegistry({
    connectors: connectors ?? daemonConnectors(config, work),
    now,
  });
  const planning = createPlanning({ store, manager, sources });
  const hours = createHours({
    ...hoursOptions(config),
    board: createBoard(boardOptions(config, work)),
    planning,
    manager,
    now,
    newId: randomUUID,
  });
  const triage = runtime
    ? createTriage({
        runtime,
        projects: () => Object.values(manager.snapshot().projects),
        directory: join(config.dataDirectory, TRIAGE_FOLDER),
        record: (event) => {
          manager.recordWorkspaceEvent(event);
        },
        newId: randomUUID,
        now,
      })
    : null;
  const project = `${API_PREFIX}/projects/:projectId`;
  const card = `${project}/work/items/:key`;

  server.post(`${API_PREFIX}/triage`, { bodyLimit: TRIAGE_BODY_LIMIT }, async (request, reply) => {
    if (!triage) return reply.code(404).send({ error: 'not_found', message: 'No engine here.' });
    const body = triageBodySchema.parse(request.body);
    return triage.suggest({ text: body.text, attachments: body.attachments });
  });

  server.get<OfCard>(`${card}/hours/cards`, (request) =>
    hours.cards(request.params.projectId, request.params.key),
  );

  server.post<OfCard>(`${card}/hours/preview`, (request) =>
    hours.preview(
      request.params.projectId,
      request.params.key,
      hoursEntryBodySchema.parse(request.body),
    ),
  );

  server.post<OfCard>(`${card}/hours/log`, (request) =>
    hours.log(request.params.projectId, request.params.key, logHoursBodySchema.parse(request.body)),
  );

  server.post<OfTimeEntry>(`${card}/hours/entries/:entryId/delete-preview`, (request) =>
    hours.previewDeletion(
      request.params.projectId,
      request.params.key,
      request.params.entryId,
      hoursDeletionBodySchema.parse(request.body),
    ),
  );

  server.post<OfTimeEntry>(`${card}/hours/entries/:entryId/delete`, (request) =>
    hours.deleteEntry(
      request.params.projectId,
      request.params.key,
      request.params.entryId,
      deleteHoursBodySchema.parse(request.body),
    ),
  );

  server.get<OfProject>(`${project}/sources`, (request) =>
    sources.latest(request.params.projectId, manager.projectPath(request.params.projectId)),
  );

  server.post<OfProject>(`${project}/sources/sync`, (request) =>
    sources.sync(request.params.projectId, manager.projectPath(request.params.projectId)),
  );

  server.get(`${API_PREFIX}/plan`, () => planning.view());

  server.post(`${API_PREFIX}/plan/sync`, () => planning.sync());

  server.post(`${API_PREFIX}/plan/day`, (request) =>
    planning.orderDay(orderPlanDayBodySchema.parse(request.body)),
  );

  server.post(`${API_PREFIX}/plan/estimate`, (request) =>
    planning.estimate(estimatePlanItemBodySchema.parse(request.body)),
  );

  server.get(`${API_PREFIX}/summary`, (request): MeetingSummary => {
    const until = now();
    const asked = Date.parse(summaryQuerySchema.parse(request.query).since);
    const since = new Date(Math.max(asked, until.getTime() - LONGEST_SUMMARY_DAYS * DAY_MS));
    const workspace = manager.snapshot();
    return meetingSummaryOf({
      workspace,
      events: store.readTypesSince(MOVED_EVENTS, since.toISOString()),
      reviews: Object.fromEntries(
        Object.values(workspace.projects).map((project) => [
          project.id,
          work.latest(project.path).snapshot?.reviews ?? [],
        ]),
      ),
      since: since.toISOString(),
      until: until.toISOString(),
    });
  });
}
