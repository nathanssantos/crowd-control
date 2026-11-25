import {
  type CreateRequestResponse,
  createRequestResponseSchema,
  type EventEnvelope,
  type HeavyWorkResponse,
  heavyWorkResponseSchema,
  type ObservationStatus,
  observationStatusSchema,
  type OpenSessionResponse,
  openSessionResponseSchema,
  parseEnvelope,
  type PruneResponse,
  pruneResponseSchema,
  type WorktreesResponse,
  worktreesResponseSchema,
} from '@crowd-control/protocol';
import { z } from 'zod';

export interface FleetClient {
  observation: () => Promise<ObservationStatus>;
  installObservation: (fingerprint: string) => Promise<ObservationStatus>;
  uninstallObservation: (fingerprint: string) => Promise<ObservationStatus>;
  terminalEvents: (terminalId: string) => Promise<EventEnvelope[]>;
  resumeSession: (sessionId: string) => Promise<CreateRequestResponse>;
  leaveLine: (requestId: string) => Promise<void>;
  heavyWork: (projectId: string) => Promise<HeavyWorkResponse>;
  worktrees: (projectId: string) => Promise<WorktreesResponse>;
  prunePlan: (projectId: string) => Promise<PruneResponse>;
  prune: (projectId: string, paths: string[]) => Promise<PruneResponse>;
  openSession: (projectId: string, worktree: string) => Promise<OpenSessionResponse>;
}

export interface FleetTransport {
  getJson: (path: string) => Promise<unknown>;
  post: (path: string, body?: unknown) => Promise<Response>;
}

const terminalEventsSchema = z.object({ events: z.array(z.unknown()) });

function knownEnvelope(raw: unknown): EventEnvelope[] {
  try {
    return [parseEnvelope(raw)];
  } catch (error) {
    console.warn('event dropped: it does not match the protocol', error);
    return [];
  }
}

export function createFleetClient({ getJson, post }: FleetTransport): FleetClient {
  const projectPath = (projectId: string) => `/projects/${encodeURIComponent(projectId)}`;
  const answerTo = async (path: string, body?: unknown): Promise<unknown> =>
    (await post(path, body)).json();

  return {
    observation: async () => observationStatusSchema.parse(await getJson('/observation')),
    installObservation: async (fingerprint) =>
      observationStatusSchema.parse(await answerTo('/observation/install', { fingerprint })),
    uninstallObservation: async (fingerprint) =>
      observationStatusSchema.parse(await answerTo('/observation/uninstall', { fingerprint })),
    terminalEvents: async (terminalId) =>
      terminalEventsSchema
        .parse(await getJson(`/terminal-sessions/${encodeURIComponent(terminalId)}/events`))
        .events.flatMap(knownEnvelope),
    resumeSession: async (sessionId) =>
      createRequestResponseSchema.parse(
        await answerTo(`/sessions/${encodeURIComponent(sessionId)}/resume`),
      ),
    leaveLine: async (requestId) => {
      await post(`/requests/${encodeURIComponent(requestId)}/leave-line`);
    },
    heavyWork: async (projectId) =>
      heavyWorkResponseSchema.parse(await getJson(`${projectPath(projectId)}/heavy-work`)),
    worktrees: async (projectId) =>
      worktreesResponseSchema.parse(await getJson(`${projectPath(projectId)}/worktrees`)),
    prunePlan: async (projectId) =>
      pruneResponseSchema.parse(await answerTo(`${projectPath(projectId)}/worktrees/prune-plan`)),
    prune: async (projectId, paths) =>
      pruneResponseSchema.parse(
        await answerTo(`${projectPath(projectId)}/worktrees/prune`, { paths }),
      ),
    openSession: async (projectId, worktree) =>
      openSessionResponseSchema.parse(
        await answerTo(`${projectPath(projectId)}/sessions`, { worktree }),
      ),
  };
}
