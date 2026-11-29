import { PROJECT_CONVERSATION_HOOK_PATH, TOKEN_SCHEME } from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { TerminalBrain } from './terminal-brain.ts';

export const TERMINAL_HOOK_PATH = '/hooks/assistant-terminal';
export const CONTEXT_WAIT_MS = 1000 * 15; // 15 s

const hookSchema = z.looseObject({
  hook_event_name: z.string(),
  session_id: z.string().max(200).optional(),
  prompt: z.string().optional(),
  transcript_path: z.string().max(4_096).optional(),
  permission_mode: z.string().max(100).optional(),
  effort: z
    .union([
      z.string().max(100),
      z.object({ level: z.string().max(100) }).transform((effort) => effort.level),
    ])
    .optional(),
  source: z.string().max(100).optional(),
  agent_id: z.string().max(200).optional(),
  last_assistant_message: z.string().optional(),
  background_tasks: z.array(z.unknown()).optional(),
});

export interface HookTarget {
  brain: Pick<TerminalBrain, 'prompted' | 'stopped'>;
  ended: () => void;
  sessionSeen?: (sessionId: string) => void;
  waiting?: (waits: boolean) => void;
}

const WAITS_FOR_AN_ANSWER = 'PermissionRequest';
const MOVED_ON = new Set(['PostToolBatch', 'UserPromptSubmit', 'Stop', 'StopFailure']);

export interface TerminalHookOptions {
  holdsSecret: (candidate: string | undefined) => boolean;
  brain: Pick<TerminalBrain, 'prompted' | 'stopped'>;
  active: () => boolean;
  ended: () => void;
  contextWaitMs?: number;
}

export interface ProjectConversationHookOptions {
  holdsSecret: (candidate: string | undefined) => boolean;
  targetOf: (token: string) => HookTarget | null;
  contextWaitMs?: number;
}

function secretOf(header: string | string[] | undefined): string | undefined {
  const value = Array.isArray(header) ? header[0] : header;
  const prefix = `${TOKEN_SCHEME} `;
  return value?.startsWith(prefix) ? value.slice(prefix.length) : undefined;
}

function withinTime<T>(work: Promise<T>, waitMs: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve(fallback);
    }, waitMs);
    timer.unref();
    void work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}

function registerHookRoute(
  server: FastifyInstance,
  path: string,
  holdsSecret: (candidate: string | undefined) => boolean,
  targetOf: (token: string) => HookTarget | null,
  contextWaitMs: number,
): void {
  server.post<{ Params: { token?: string } }>(path, async (request, reply) => {
    if (request.headers.origin !== undefined) {
      return reply.code(403).send({ error: 'from_a_browser' });
    }
    if (!holdsSecret(secretOf(request.headers.authorization))) {
      return reply.code(401).send({ error: 'not_signed_in' });
    }
    const parsed = hookSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'not_a_hook' });
    const target = targetOf(request.params.token ?? '');
    if (target === null) return reply.code(204).send();
    const hook = parsed.data;
    if (hook.agent_id !== undefined) return reply.code(204).send();
    if (hook.session_id !== undefined) target.sessionSeen?.(hook.session_id);
    if (hook.hook_event_name === WAITS_FOR_AN_ANSWER) target.waiting?.(true);
    if (MOVED_ON.has(hook.hook_event_name)) target.waiting?.(false);
    const transcriptPath = hook.transcript_path ?? null;
    const reported = { permissionMode: hook.permission_mode ?? null, effort: hook.effort ?? null };
    switch (hook.hook_event_name) {
      case 'UserPromptSubmit': {
        const context = await withinTime(
          target.brain.prompted({
            prompt: hook.prompt ?? '',
            transcriptPath,
            source: hook.source ?? null,
            ...reported,
          }),
          contextWaitMs,
          null,
        );
        if (context === null) return reply.code(204).send();
        return reply.send({
          hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: context },
        });
      }
      case 'Stop':
        target.brain.stopped({
          transcriptPath,
          lastMessage: hook.last_assistant_message ?? null,
          backgroundWork: (hook.background_tasks?.length ?? 0) > 0,
          ...reported,
        });
        return reply.code(204).send();
      case 'SessionEnd':
        target.ended();
        return reply.code(204).send();
      default:
        return reply.code(204).send();
    }
  });
}

export function registerTerminalHook(server: FastifyInstance, options: TerminalHookOptions): void {
  registerHookRoute(
    server,
    TERMINAL_HOOK_PATH,
    options.holdsSecret,
    () => (options.active() ? { brain: options.brain, ended: options.ended } : null),
    options.contextWaitMs ?? CONTEXT_WAIT_MS,
  );
}

export function registerProjectConversationHook(
  server: FastifyInstance,
  options: ProjectConversationHookOptions,
): void {
  registerHookRoute(
    server,
    `${PROJECT_CONVERSATION_HOOK_PATH}/:token`,
    options.holdsSecret,
    options.targetOf,
    options.contextWaitMs ?? CONTEXT_WAIT_MS,
  );
}
