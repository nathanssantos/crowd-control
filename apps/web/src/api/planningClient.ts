import {
  type EstimatePlanItemBody,
  type HoursCardsResponse,
  hoursCardsResponseSchema,
  type HoursEntryBody,
  type HoursLogged,
  hoursLoggedSchema,
  type HoursPreview,
  hoursPreviewSchema,
  type LogHoursBody,
  type MeetingSummary,
  meetingSummarySchema,
  type OrderPlanDayBody,
  type PlanResponse,
  planResponseSchema,
  type TriageBody,
  type TriageSuggestion,
  triageSuggestionSchema,
} from '@crowd-control/protocol';

export interface PlanningApi {
  plan: () => Promise<PlanResponse>;
  syncPlan: () => Promise<PlanResponse>;
  orderPlanDay: (body: OrderPlanDayBody) => Promise<PlanResponse>;
  estimatePlanItem: (body: EstimatePlanItemBody) => Promise<PlanResponse>;
  meetingSummary: (since: string) => Promise<MeetingSummary>;
  hoursCards: (projectId: string, key: string) => Promise<HoursCardsResponse>;
  previewHours: (projectId: string, key: string, body: HoursEntryBody) => Promise<HoursPreview>;
  logHours: (projectId: string, key: string, body: LogHoursBody) => Promise<HoursLogged>;
  suggestDestination: (body: TriageBody) => Promise<TriageSuggestion>;
}

export const PLANNING_API_METHODS = [
  'plan',
  'syncPlan',
  'orderPlanDay',
  'estimatePlanItem',
  'meetingSummary',
  'hoursCards',
  'previewHours',
  'logHours',
  'suggestDestination',
] as const satisfies readonly (keyof PlanningApi)[];

interface Transport {
  getJson: (path: string) => Promise<unknown>;
  postJson: (path: string, body?: unknown) => Promise<unknown>;
}

function cardPath(projectId: string, key: string): string {
  return `/projects/${encodeURIComponent(projectId)}/work/items/${encodeURIComponent(key)}`;
}

export function planningHttpMethods({ getJson, postJson }: Transport): PlanningApi {
  return {
    plan: async () => planResponseSchema.parse(await getJson('/plan')),
    syncPlan: async () => planResponseSchema.parse(await postJson('/plan/sync')),
    orderPlanDay: async (body) => planResponseSchema.parse(await postJson('/plan/day', body)),
    estimatePlanItem: async (body) =>
      planResponseSchema.parse(await postJson('/plan/estimate', body)),
    meetingSummary: async (since) =>
      meetingSummarySchema.parse(await getJson(`/summary?since=${encodeURIComponent(since)}`)),
    hoursCards: async (projectId, key) =>
      hoursCardsResponseSchema.parse(await getJson(`${cardPath(projectId, key)}/hours/cards`)),
    previewHours: async (projectId, key, body) =>
      hoursPreviewSchema.parse(await postJson(`${cardPath(projectId, key)}/hours/preview`, body)),
    logHours: async (projectId, key, body) =>
      hoursLoggedSchema.parse(await postJson(`${cardPath(projectId, key)}/hours/log`, body)),
    suggestDestination: async (body) =>
      triageSuggestionSchema.parse(await postJson('/triage', body)),
  };
}
