import { PROJECT_CONVERSATION_HOOK_PATH, TOKEN_SCHEME } from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  createGuidanceNotes,
  type GuidanceNotes,
  promptOutput,
  type SessionGuidance,
  sessionStartOutput,
} from './session-guidance.ts';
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
  tool_name: z.string().max(200).optional(),
});

export interface HookTarget {
  brain: Pick<TerminalBrain, 'prompted' | 'stopped'>;
  folder?: () => string | null;
  ended: () => void;
  sessionSeen?: (sessionId: string) => void;
  waiting?: (signal: WaitSignal) => void;
}

export type WaitSignal =
  | { kind: 'asked'; toolName: string | null }
  | { kind: 'moved_on'; answered: boolean; transcriptPath: string | null };

const ANSWERED = 'PostToolBatch';

const WAITS_FOR_AN_ANSWER = 'PermissionRequest';
const MOVED_ON = new Set(['PostToolBatch', 'UserPromptSubmit', 'Stop', 'StopFailure']);

export interface TerminalHookOptions {
  holdsSecret: (candidate: string | undefined) => boolean;
  brain: Pick<TerminalBrain, 'prompted' | 'stopped'>;
  active: () => boolean;
  ended: () => void;
  sessionSeen?: (sessionId: string) => void;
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
  notes: GuidanceNotes | null;
}

interface HookAnswering {
  target: HookTarget;
  contextWaitMs: number;
  notes: GuidanceNotes | null;
}

type ParsedHook = z.infer<typeof hookSchema>;

type HookAnswer = { status: 204 } | { status: 200; body: unknown };

const NO_CONTENT: HookAnswer = { status: 204 };

function noteHookState(target: HookTarget, hook: ParsedHook): void {
  if (hook.session_id !== undefined) target.sessionSeen?.(hook.session_id);
  if (hook.hook_event_name === WAITS_FOR_AN_ANSWER) {
    target.waiting?.({ kind: 'asked', toolName: hook.tool_name ?? null });
  }
  if (MOVED_ON.has(hook.hook_event_name)) {
    target.waiting?.({
      kind: 'moved_on',
      answered: hook.hook_event_name === ANSWERED,
      transcriptPath: hook.transcript_path ?? null,
    });
  }
}

function guidedSession({ target }: HookAnswering, hook: ParsedHook) {
  return { sessionId: hook.session_id ?? '', folder: target.folder?.() ?? null };
}

function answerSessionStart(answering: HookAnswering, hook: ParsedHook): HookAnswer {
  if (answering.notes === null) return NO_CONTENT;
  const context = answering.notes.atStart(guidedSession(answering, hook));
  return { status: 200, body: sessionStartOutput(context) };
}

async function answerPrompt(answering: HookAnswering, hook: ParsedHook): Promise<HookAnswer> {
  const { target, contextWaitMs } = answering;
  const languageChange = answering.notes?.changeSinceTold(guidedSession(answering, hook)) ?? null;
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
  return { status: 200, body: promptOutput(told.join('\n\n')) };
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
        notes: route.notes,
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
    targetOf: () =>
      options.active()
        ? {
            brain: options.brain,
            ended: options.ended,
            ...(options.sessionSeen ? { sessionSeen: options.sessionSeen } : {}),
          }
        : null,
    contextWaitMs: options.contextWaitMs ?? CONTEXT_WAIT_MS,
    notes: options.sessionGuidance ? createGuidanceNotes(options.sessionGuidance) : null,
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
    notes: options.sessionGuidance ? createGuidanceNotes(options.sessionGuidance) : null,
  });
}
