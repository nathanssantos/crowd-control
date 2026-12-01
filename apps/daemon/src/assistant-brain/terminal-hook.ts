import { PROJECT_CONVERSATION_HOOK_PATH, TOKEN_SCHEME } from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { scheduledPromptsOf, type TerminalBrain } from './terminal-brain.ts';

export const TERMINAL_HOOK_PATH = '/hooks/assistant-terminal';
const CONTEXT_WAIT_MS = 1000 * 15; // 15 s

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
  session_crons: z.array(z.unknown()).optional(),
});

export interface SessionGuidance {
  atStart: (folder: string | null) => string;
  languageOf: (folder: string | null) => string | null;
  languageChanged: (language: string) => string;
}

export interface HookTarget {
  brain: Pick<TerminalBrain, 'prompted' | 'stopped'>;
  folder?: () => string | null;
  ended: () => void;
  sessionSeen?: (sessionId: string) => void;
  waiting?: (waits: boolean) => void;
  modeSeen?: (permissionMode: string) => void;
}

const WAITS_FOR_AN_ANSWER = 'PermissionRequest';
const MOVED_ON = new Set(['PostToolBatch', 'UserPromptSubmit', 'Stop', 'StopFailure']);

export interface TerminalHookOptions {
  holdsSecret: (candidate: string | undefined) => boolean;
  brain: Pick<TerminalBrain, 'prompted' | 'stopped'>;
  active: () => boolean;
  ended: () => void;
  contextWaitMs?: number;
  sessionGuidance?: SessionGuidance;
}

export interface ProjectConversationHookOptions {
  holdsSecret: (candidate: string | undefined) => boolean;
  targetOf: (token: string) => HookTarget | null;
  contextWaitMs?: number;
  sessionGuidance?: SessionGuidance;
}

function secretOf(header: string | string[] | undefined): string | undefined {
  const value = Array.isArray(header) ? header[0] : header;
  const prefix = `${TOKEN_SCHEME} `;
  return value?.startsWith(prefix) ? value.slice(prefix.length) : undefined;
}

function withinTime<T>(
  work: Promise<T>,
  { waitMs, fallback }: { waitMs: number; fallback: T },
): Promise<T> {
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

interface HookRoute {
  path: string;
  holdsSecret: (candidate: string | undefined) => boolean;
  targetOf: (token: string) => HookTarget | null;
  contextWaitMs: number;
  sessionGuidance: SessionGuidance | null;
  languagesTold: Map<string, string | null>;
}

interface HookAnswering {
  target: HookTarget;
  contextWaitMs: number;
  sessionGuidance: SessionGuidance | null;
  languagesTold: Map<string, string | null>;
}

type ParsedHook = z.infer<typeof hookSchema>;

type HookAnswer = { status: 204 } | { status: 200; body: unknown };

const NO_CONTENT: HookAnswer = { status: 204 };

function noteHookState(target: HookTarget, hook: ParsedHook): void {
  if (hook.session_id !== undefined) target.sessionSeen?.(hook.session_id);
  if (hook.permission_mode !== undefined) target.modeSeen?.(hook.permission_mode);
  if (hook.hook_event_name === WAITS_FOR_AN_ANSWER) target.waiting?.(true);
  if (MOVED_ON.has(hook.hook_event_name)) target.waiting?.(false);
}

function answerSessionStart(answering: HookAnswering, hook: ParsedHook): HookAnswer {
  const { sessionGuidance, languagesTold, target } = answering;
  if (sessionGuidance === null) return NO_CONTENT;
  const folder = target.folder?.() ?? null;
  languagesTold.set(hook.session_id ?? '', sessionGuidance.languageOf(folder));
  return {
    status: 200,
    body: {
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext: sessionGuidance.atStart(folder),
      },
    },
  };
}

function languageChangeSinceTold(answering: HookAnswering, hook: ParsedHook): string | null {
  const { sessionGuidance, languagesTold, target } = answering;
  if (sessionGuidance === null) return null;
  const session = hook.session_id ?? '';
  const now = sessionGuidance.languageOf(target.folder?.() ?? null);
  const told = languagesTold.has(session) ? languagesTold.get(session) : now;
  languagesTold.set(session, now);
  return now === null || now === told ? null : sessionGuidance.languageChanged(now);
}

async function answerPrompt(answering: HookAnswering, hook: ParsedHook): Promise<HookAnswer> {
  const { target, contextWaitMs } = answering;
  const languageChange = languageChangeSinceTold(answering, hook);
  const context = await withinTime(
    target.brain.prompted({
      prompt: hook.prompt ?? '',
      transcriptPath: hook.transcript_path ?? null,
      source: hook.source ?? null,
      ...reportedSettings(hook),
    }),
    { waitMs: contextWaitMs, fallback: null },
  );
  const told = [languageChange, context].filter((part): part is string => part !== null);
  if (told.length === 0) return NO_CONTENT;
  return {
    status: 200,
    body: {
      hookSpecificOutput: {
        hookEventName: 'UserPromptSubmit',
        additionalContext: told.join('\n\n'),
      },
    },
  };
}

function reportedSettings(hook: ParsedHook) {
  return { permissionMode: hook.permission_mode ?? null, effort: hook.effort ?? null };
}

async function answerHook(answering: HookAnswering, hook: ParsedHook): Promise<HookAnswer> {
  const { target } = answering;
  if (hook.agent_id !== undefined) return NO_CONTENT;
  noteHookState(target, hook);
  switch (hook.hook_event_name) {
    case 'SessionStart':
      return answerSessionStart(answering, hook);
    case 'UserPromptSubmit':
      return answerPrompt(answering, hook);
    case 'Stop':
    case 'StopFailure':
      target.brain.stopped({
        transcriptPath: hook.transcript_path ?? null,
        lastMessage: hook.last_assistant_message ?? null,
        backgroundWork: (hook.background_tasks?.length ?? 0) > 0,
        scheduledPrompts: scheduledPromptsOf(hook.session_crons),
        ...reportedSettings(hook),
      });
      return NO_CONTENT;
    case 'SessionEnd':
      target.ended();
      return NO_CONTENT;
    default:
      return NO_CONTENT;
  }
}

function registerHookRoute(server: FastifyInstance, route: HookRoute): void {
  server.post<{ Params: { token?: string } }>(route.path, async (request, reply) => {
    if (request.headers.origin !== undefined) {
      return reply.code(403).send({ error: 'from_a_browser' });
    }
    if (!route.holdsSecret(secretOf(request.headers.authorization))) {
      return reply.code(401).send({ error: 'not_signed_in' });
    }
    const parsed = hookSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'not_a_hook' });
    const target = route.targetOf(request.params.token ?? '');
    if (target === null) return reply.code(204).send();
    const answer = await answerHook(
      {
        target,
        contextWaitMs: route.contextWaitMs,
        sessionGuidance: route.sessionGuidance,
        languagesTold: route.languagesTold,
      },
      parsed.data,
    );
    if (answer.status === 204) return reply.code(204).send();
    return reply.send(answer.body);
  });
}

export function registerTerminalHook(server: FastifyInstance, options: TerminalHookOptions): void {
  registerHookRoute(server, {
    path: TERMINAL_HOOK_PATH,
    holdsSecret: options.holdsSecret,
    targetOf: () => (options.active() ? { brain: options.brain, ended: options.ended } : null),
    contextWaitMs: options.contextWaitMs ?? CONTEXT_WAIT_MS,
    sessionGuidance: options.sessionGuidance ?? null,
    languagesTold: new Map(),
  });
}

export function registerProjectConversationHook(
  server: FastifyInstance,
  options: ProjectConversationHookOptions,
): void {
  registerHookRoute(server, {
    path: `${PROJECT_CONVERSATION_HOOK_PATH}/:token`,
    holdsSecret: options.holdsSecret,
    targetOf: options.targetOf,
    contextWaitMs: options.contextWaitMs ?? CONTEXT_WAIT_MS,
    sessionGuidance: options.sessionGuidance ?? null,
    languagesTold: new Map(),
  });
}
