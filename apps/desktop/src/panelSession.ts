import { SESSION_COOKIE } from '@crowd-control/protocol';
import { z } from 'zod';

const BUSY: ReadonlySet<string> = new Set(['working', 'waiting']);

const workspaceSchema = z.object({
  sessions: z.record(z.string(), z.object({ state: z.string() })),
});

const refusalSchema = z.object({ error: z.literal('not_signed_in') });

export function isRefusalOfTheService(status: number, body: unknown): boolean {
  return status === 401 && refusalSchema.safeParse(body).success;
}

export function agentsAtWork(workspace: unknown): number {
  const parsed = workspaceSchema.safeParse(workspace);
  if (!parsed.success) return 0;
  return Object.values(parsed.data.sessions).filter((session) => BUSY.has(session.state)).length;
}

export function panelCookie(origin: string, token: string) {
  return {
    url: origin,
    name: SESSION_COOKIE,
    value: token,
    httpOnly: true,
    sameSite: 'strict',
    path: '/',
  } as const;
}

export function cookieHeader(token: string): Record<string, string> {
  return { Cookie: `${SESSION_COOKIE}=${token}` };
}
