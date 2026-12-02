import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

const SESSIONS_FOLDER = 'sessions';

const NOT_RUNNING_A_TURN: ReadonlySet<string> = new Set(['idle', 'shell']);

const presenceFileSchema = z.object({
  sessionId: z.string(),
  status: z.string(),
  statusUpdatedAt: z.number(),
});

export interface ClaudePresence {
  status: string;
  changedAt: number;
}

export interface PresencePlace {
  configDirectory: string;
  pid: number;
  sessionId: string;
}

export type PresenceOf = (place: PresencePlace) => ClaudePresence | null;

export function presenceFilePath({ configDirectory, pid }: PresencePlace): string {
  return join(configDirectory, SESSIONS_FOLDER, `${String(pid)}.json`);
}

export function presenceOfText(text: string, sessionId: string): ClaudePresence | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = presenceFileSchema.safeParse(raw);
  if (!parsed.success || parsed.data.sessionId !== sessionId) return null;
  return { status: parsed.data.status, changedAt: parsed.data.statusUpdatedAt };
}

export const readClaudePresence: PresenceOf = (place) => {
  try {
    return presenceOfText(readFileSync(presenceFilePath(place), 'utf8'), place.sessionId);
  } catch {
    return null;
  }
};

export function runsNoTurn(presence: ClaudePresence): boolean {
  return NOT_RUNNING_A_TURN.has(presence.status);
}
