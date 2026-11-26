import { tmpdir } from 'node:os';
import {
  type AccountInfo,
  type HookInput,
  type HookJSONOutput,
  type Options,
  query,
  type SDKControlGetUsageResponse,
  type SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk';
import {
  type DomainEvent,
  ESTIMATE_TOOL,
  HAND_OVER_TOOL,
  MANAGED_SESSION_VARIABLE,
  PANEL_TOOL_SERVER,
  permissionModeSchema,
} from '@crowd-control/protocol';
import { createPanelTools } from './hand-over.ts';
import { InputQueue } from './input-queue.ts';
import { conversationTitle, listConversations, readHistory } from './conversations.ts';
import { liveFrameOf } from './live.ts';
import { AUTO_DENIED_WAIT_SECONDS, createPermissionGate } from './permission-gate.ts';
import { withReadOnlyToolset } from './read-only.ts';
import type {
  AccountInspection,
  AgentRuntime,
  OutgoingMessage,
  RuntimeAccount,
  RuntimeSession,
  RuntimeUsage,
  RuntimeUsageWindow,
  SessionHandlers,
  StartSessionOptions,
  ToolAboutToRun,
} from './runtime.ts';
import { createSdkMessageMapper } from './sdk-message-mapper.ts';

export const CLIENT_APP = 'crowd-control/0.0.0';

const TASK_LIST_TOOLS = ['TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet'];
const CONFIG_DIRECTORY_VARIABLE = 'CLAUDE_CONFIG_DIR';
const NO_SOURCE = 'none';
const ACCOUNT_PROBE_TIMEOUT_MS = 1000 * 30; // 30 s

const PARENT_SESSION_VARIABLES: ReadonlySet<string> = new Set([
  'CLAUDECODE',
  'CLAUDE_CODE_CHILD_NOTES_DIR',
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_EXECPATH',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_CODE_SESSION_ATTENDED',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_EFFORT',
  'CLAUDE_PID',
]);

const MAX_STDERR_CHARS = 4_000;
const HELD_CALL_WAIT_SECONDS = 60 * 60 * 12; // 12 h

export function environmentForSession(
  parent: NodeJS.ProcessEnv,
  configDirectory: string | null = null,
): Record<string, string> {
  const environment: Record<string, string> = {};
  for (const [name, value] of Object.entries(parent)) {
    if (value !== undefined && !PARENT_SESSION_VARIABLES.has(name)) environment[name] = value;
  }
  return {
    ...environment,
    CLAUDE_AGENT_SDK_CLIENT_APP: CLIENT_APP,
    CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: '1',
    [MANAGED_SESSION_VARIABLE]: '1',
    ...(configDirectory ? { [CONFIG_DIRECTORY_VARIABLE]: configDirectory } : {}),
  };
}

const PLAN_WINDOWS = ['five_hour', 'seven_day', 'seven_day_opus', 'seven_day_sonnet'] as const;
const PERCENT = 100;

function usageOf(answer: SDKControlGetUsageResponse): RuntimeUsage | null {
  const limits = answer.rate_limits;
  if (!answer.rate_limits_available || !limits) return null;
  const plan = PLAN_WINDOWS.flatMap((limitType) => {
    const window = limits[limitType];
    return window ? usageWindow(limitType, null, window.utilization, window.resets_at) : [];
  });
  const byModel = (limits.model_scoped ?? []).flatMap((window) =>
    usageWindow(
      `model:${window.display_name}`,
      window.display_name,
      window.utilization,
      window.resets_at,
    ),
  );
  return { windows: [...plan, ...byModel] };
}

function usageWindow(
  limitType: string,
  label: string | null,
  percentage: number | null,
  resetsAt: string | null,
): RuntimeUsageWindow[] {
  if (percentage === null) return [];
  const reset = resetsAt === null ? Number.NaN : Date.parse(resetsAt);
  return [
    {
      limitType,
      label,
      utilization: percentage / PERCENT,
      resetsAt: Number.isNaN(reset) ? null : new Date(reset).toISOString(),
    },
  ];
}

function accountOf(info: AccountInfo): RuntimeAccount | null {
  const authentication =
    [info.apiKeySource, info.tokenSource].find((source) => source && source !== NO_SOURCE) ?? null;
  if (!info.email && !info.organization && !info.subscriptionType && !authentication) return null;
  return {
    organization: info.organization ?? null,
    plan: info.subscriptionType ?? null,
    email: info.email ?? null,
    authentication,
  };
}

export function toSdkUserMessage(message: OutgoingMessage): SDKUserMessage {
  const images = message.images.map((image) => ({
    type: 'image' as const,
    source: { type: 'base64' as const, media_type: image.mediaType, data: image.dataBase64 },
  }));
  const text = message.text.length > 0 ? [{ type: 'text' as const, text: message.text }] : [];
  return {
    type: 'user',
    message: { role: 'user', content: [...images, ...text] } as SDKUserMessage['message'],
    parent_tool_use_id: null,
    priority: message.priority,
    uuid: message.messageId as SDKUserMessage['uuid'],
  };
}

const INSTRUCTION_SCOPES = {
  User: 'user',
  Project: 'project',
  Local: 'local',
  Managed: 'managed',
} as const;

export function instructionsLoadedEvent(sessionId: string, input: HookInput): DomainEvent | null {
  if (input.hook_event_name !== 'InstructionsLoaded') return null;
  return {
    type: 'session.instructions_loaded',
    payload: {
      sessionId,
      instruction: {
        path: input.file_path,
        scope: INSTRUCTION_SCOPES[input.memory_type],
        reason: input.load_reason,
      },
    },
  };
}

export function createEffortObserver(sessionId: string): (input: HookInput) => DomainEvent | null {
  const observed = new Map<string, string>();
  return (input) => {
    const effort = input.effort?.level ?? null;
    const agentId = input.agent_id ?? null;
    const agentType = agentId === null ? null : (input.agent_type ?? null);
    if (effort === null && agentType === null) return null;
    const key = agentId ?? '';
    const seen = `${effort ?? ''} ${agentType ?? ''}`;
    if (observed.get(key) === seen) return null;
    observed.set(key, seen);
    return {
      type: 'agent.observed',
      payload: {
        sessionId,
        agentId,
        agentToolUseId: null,
        model: null,
        effort,
        ...(agentType === null ? {} : { agentType }),
      },
    };
  };
}

function heldUntilFree(
  handlers: Pick<SessionHandlers, 'onToolAboutToRun'>,
  hookInput: Extract<HookInput, { hook_event_name: 'PreToolUse' }>,
  signal: AbortSignal,
): Promise<string | null> {
  if (!handlers.onToolAboutToRun) return Promise.resolve(null);
  const { tool_input: input } = hookInput;
  const call: ToolAboutToRun = {
    toolUseId: hookInput.tool_use_id,
    toolName: hookInput.tool_name,
    agentId: hookInput.agent_id ?? null,
    input: typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {},
  };
  return handlers.onToolAboutToRun(call, signal);
}

function withNoteToTheAgent(note: string | null): HookJSONOutput {
  if (note === null) return { continue: true };
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: note } };
}

export type StartQuery = typeof query;

export function createClaudeCodeRuntime(startQuery: StartQuery = query): AgentRuntime {
  return { startSession, inspectAccount, listConversations, conversationTitle, readHistory };

  async function inspectAccount(configDirectory: string | null): Promise<AccountInspection> {
    const input = new InputQueue<SDKUserMessage>();
    const probe = startQuery({
      prompt: input,
      options: {
        cwd: tmpdir(),
        env: environmentForSession(process.env, configDirectory),
        settingSources: [],
        persistSession: false,
      },
    });
    let timer: NodeJS.Timeout | undefined;
    const tooLate = new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        resolve(null);
      }, ACCOUNT_PROBE_TIMEOUT_MS);
    });
    const orNothing = <T>(asked: Promise<T>): Promise<T | null> =>
      Promise.race([asked.catch(() => null), tooLate]);
    try {
      const info = await orNothing(probe.accountInfo());
      const account = info ? accountOf(info) : null;
      if (!account) return { account: null, usage: null };
      const usage = await orNothing(
        probe.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }),
      );
      return { account, usage: usage ? usageOf(usage) : null };
    } catch {
      return { account: null, usage: null };
    } finally {
      clearTimeout(timer);
      input.end();
      probe.close();
    }
  }

  function startSession(options: StartSessionOptions): RuntimeSession {
    const { sessionId, handlers } = options;
    const input = new InputQueue<SDKUserMessage>();
    const mapper = createSdkMessageMapper(sessionId, options.costSoFarUsd);
    const observeEffort = createEffortObserver(sessionId);
    let recentStderr = '';
    let closed = false;

    const gate = createPermissionGate(handlers);

    const sdkOptions: Options = {
      cwd: options.cwd,
      permissionMode: options.permissionMode,
      settingSources: ['user', 'project', 'local'],
      systemPrompt: {
        type: 'preset',
        preset: 'claude_code',
        ...(options.instructions ? { append: options.instructions } : {}),
      },
      tools: { type: 'preset', preset: 'claude_code' },
      mcpServers: {
        [PANEL_TOOL_SERVER]: createPanelTools(options.cwd, {
          onEstimate: (minutes, note) => {
            handlers.onEvent({ type: 'session.estimated', payload: { sessionId, minutes, note } });
          },
        }),
      },
      allowedTools: [...TASK_LIST_TOOLS, HAND_OVER_TOOL, ESTIMATE_TOOL],
      ...(options.deniedRules?.length ? { disallowedTools: [...options.deniedRules] } : {}),
      forwardSubagentText: true,
      includePartialMessages: true,
      env: environmentForSession(process.env, options.configDirectory),
      includeHookEvents: true,
      canUseTool: gate.canUseTool,
      hooks: {
        PreToolUse: [
          {
            timeout: HELD_CALL_WAIT_SECONDS,
            hooks: [
              async (hookInput, _toolUseId, { signal }) => {
                const event = observeEffort(hookInput);
                if (event) handlers.onEvent(event);
                if (hookInput.hook_event_name !== 'PreToolUse') return { continue: true };
                const note = await heldUntilFree(handlers, hookInput, signal);
                const approval = gate.preApproval(hookInput.tool_name, hookInput.tool_input);
                return approval ?? withNoteToTheAgent(note);
              },
            ],
          },
        ],
        PermissionDenied: [{ timeout: AUTO_DENIED_WAIT_SECONDS, hooks: [gate.onPermissionDenied] }],
        InstructionsLoaded: [
          {
            hooks: [
              (hookInput) => {
                const event = instructionsLoadedEvent(sessionId, hookInput);
                if (event) handlers.onEvent(event);
                return Promise.resolve({ continue: true });
              },
            ],
          },
        ],
      },
      stderr: (chunk) => {
        recentStderr = (recentStderr + chunk).slice(-MAX_STDERR_CHARS);
      },
      ...(options.model ? { model: options.model } : {}),
      ...(options.effort ? { effort: options.effort } : {}),
      ...(options.resumeClaudeSessionId
        ? { resume: options.resumeClaudeSessionId, forkSession: options.forkConversation }
        : {}),
    };

    const running = startQuery({
      prompt: input,
      options: options.toolset
        ? withReadOnlyToolset(sdkOptions, options.toolset.roots)
        : sdkOptions,
    });

    const consume = async () => {
      try {
        for await (const message of running) {
          const frame = liveFrameOf(sessionId, message);
          if (frame) handlers.onLive(frame);
          if (message.type === 'system' && message.subtype === 'permission_denied') {
            gate.noteDenial(message.tool_use_id, message.decision_reason_type);
          }
          if (message.type === 'result') gate.forgetApprovals();
          for (const event of mapper.map(message)) handlers.onEvent(event);
        }
      } catch (error) {
        if (!closed) {
          const reason = error instanceof Error ? error.message : String(error);
          const detail = recentStderr.trim();
          handlers.onEvent({
            type: 'session.failed',
            payload: { sessionId, message: detail ? `${reason}\n${detail}` : reason },
          });
        }
      } finally {
        closed = true;
        input.end();
        handlers.onClosed();
      }
    };
    void consume();

    const reportCapabilities = async () => {
      const initialization = await running.initializationResult();
      if (closed) return;
      handlers.onEvent({
        type: 'session.capabilities',
        payload: {
          sessionId,
          models: initialization.models.map((model) => ({
            value: model.value,
            displayName: model.displayName,
            description: model.description,
            effortLevels: model.supportedEffortLevels ?? [],
          })),
          agentTypes: initialization.agents.map((agent) => ({
            name: agent.name,
            description: agent.description,
            model: agent.model ?? null,
          })),
        },
      });
    };
    reportCapabilities().catch(() => undefined);

    return {
      send(message) {
        input.push(toSdkUserMessage(message));
      },
      async interrupt() {
        if (!closed) await running.interrupt();
      },
      async setPermissionMode(mode) {
        if (closed) return mode;
        const inEffect = await running.setPermissionMode(mode);
        return permissionModeSchema.safeParse(inEffect?.mode).data ?? mode;
      },
      async setEngine(model, effort) {
        if (closed) return;
        await running.setModel(model ?? undefined);
        await running.applyFlagSettings({ effortLevel: effort });
      },
      close() {
        if (closed) return;
        closed = true;
        input.end();
        running.close();
      },
    };
  }
}

export const claudeCodeRuntime: AgentRuntime = createClaudeCodeRuntime();
