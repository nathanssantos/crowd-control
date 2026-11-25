import { type SDKMessage, USAGE_LIMIT_ERROR_PREFIXES } from '@anthropic-ai/claude-agent-sdk';
import {
  type AgentStatus,
  type DomainEvent,
  type EngineNoticeCode,
  isAgentTaskType,
  type NoticeLevel,
} from '@crowd-control/protocol';

export const MAX_TOOL_OUTPUT_CHARS = 20_000;
const MAX_STRUCTURED_RESULT_CHARS = 20_000;
const MAX_NOTICE_CHARS = 4_000;

const TOOLS_WITH_STRUCTURED_RESULT: ReadonlySet<string> = new Set([
  'TaskCreate',
  'TaskUpdate',
  'TaskList',
  'TaskGet',
  'Artifact',
]);

const SESSION_STATES = {
  idle: 'idle',
  running: 'working',
  requires_action: 'waiting',
} as const;

const TERMINAL_TASK_STATUSES: Readonly<Record<string, AgentStatus>> = {
  completed: 'completed',
  failed: 'failed',
  killed: 'stopped',
};

const EPOCH_MILLISECONDS_THRESHOLD = 1_000_000_000_000;
const AGENT_TOOLS: ReadonlySet<string> = new Set(['Agent', 'Task']);
const MAIN_AGENT = 'main';

interface RequestedAgent {
  name: string | null;
  model: string | null;
  effort: string | null;
}

export interface SdkMessageMapper {
  map(message: SDKMessage): DomainEvent[];
}

export function createSdkMessageMapper(sessionId: string, costSoFarUsd = 0): SdkMessageMapper {
  const toolNames = new Map<string, string>();
  const requestedAgents = new Map<string, RequestedAgent>();
  const observedModels = new Map<string, string>();
  const agentTasks = new Set<string>();
  let totalReportedSoFar = costSoFarUsd;
  const backgroundTasks = new Set<string>();
  const foregroundTasks = new Map<string, Extract<SDKMessage, { subtype: 'task_started' }>>();

  function backgroundStarted(
    message: Extract<SDKMessage, { subtype: 'task_started' }>,
  ): DomainEvent {
    backgroundTasks.add(message.task_id);
    foregroundTasks.delete(message.task_id);
    return {
      type: 'background.started',
      payload: {
        sessionId,
        taskId: message.task_id,
        toolUseId: message.tool_use_id ?? null,
        description: message.description,
        taskType: message.task_type ?? null,
      },
    };
  }

  function backgroundFinished(taskId: string, status: AgentStatus, summary: string): DomainEvent[] {
    foregroundTasks.delete(taskId);
    if (!backgroundTasks.delete(taskId)) return [];
    return [{ type: 'background.finished', payload: { sessionId, taskId, status, summary } }];
  }

  function modelObserved(message: Extract<SDKMessage, { type: 'assistant' }>): DomainEvent[] {
    const model: unknown = message.message.model;
    if (typeof model !== 'string' || model.length === 0 || model.startsWith('<')) return [];
    const agentId = message.agent_id ?? null;
    const key = agentId ?? message.parent_tool_use_id ?? MAIN_AGENT;
    if (observedModels.get(key) === model) return [];
    observedModels.set(key, model);
    return [
      {
        type: 'agent.observed',
        payload: {
          sessionId,
          agentId,
          agentToolUseId: message.parent_tool_use_id,
          model,
          effort: null,
        },
      },
    ];
  }

  function fromAssistant(message: Extract<SDKMessage, { type: 'assistant' }>): DomainEvent[] {
    const agentToolUseId = message.parent_tool_use_id;
    const events: DomainEvent[] = modelObserved(message);
    for (const block of blocksOf(message.message.content)) {
      if (block.type === 'text' && typeof block.text === 'string' && block.text.trim().length > 0) {
        events.push({
          type: 'message.assistant',
          payload: {
            sessionId,
            messageId: message.uuid,
            agentToolUseId,
            kind: 'text',
            text: block.text,
          },
        });
      } else if (
        block.type === 'thinking' &&
        typeof block.thinking === 'string' &&
        block.thinking.length > 0
      ) {
        events.push({
          type: 'message.assistant',
          payload: {
            sessionId,
            messageId: message.uuid,
            agentToolUseId,
            kind: 'thinking',
            text: block.thinking,
          },
        });
      } else if (isToolUse(block)) {
        toolNames.set(block.id, block.name);
        if (AGENT_TOOLS.has(block.name))
          requestedAgents.set(block.id, requestedAgentOf(block.input));
        events.push({
          type: 'tool.started',
          payload: {
            sessionId,
            toolUseId: block.id,
            agentToolUseId,
            name: block.name,
            input: asRecord(block.input),
          },
        });
      } else if (isToolResult(block)) {
        events.push(toolFinished(block, null));
      }
    }
    return events;
  }

  function fromUser(message: Extract<SDKMessage, { type: 'user' }>): DomainEvent[] {
    const blocks = blocksOf(message.message.content).filter(isToolResult);
    return blocks.map((block) =>
      toolFinished(block, blocks.length === 1 ? message.tool_use_result : null),
    );
  }

  function toolFinished(block: ToolResultBlock, structuredResult: unknown): DomainEvent {
    const text = textOf(block.content);
    const name = toolNames.get(block.tool_use_id);
    toolNames.delete(block.tool_use_id);
    return {
      type: 'tool.finished',
      payload: {
        sessionId,
        toolUseId: block.tool_use_id,
        isError: block.is_error === true,
        output: text.slice(0, MAX_TOOL_OUTPUT_CHARS),
        truncated: text.length > MAX_TOOL_OUTPUT_CHARS,
        structured:
          name && TOOLS_WITH_STRUCTURED_RESULT.has(name) ? boundedRecord(structuredResult) : null,
      },
    };
  }

  function fromSystem(message: Extract<SDKMessage, { type: 'system' }>): DomainEvent[] {
    switch (message.subtype) {
      case 'init':
        return [
          {
            type: 'session.initialized',
            payload: {
              sessionId,
              claudeSessionId: message.session_id,
              claudeCodeVersion: message.claude_code_version,
              model: message.model,
              effort: message.effort ?? null,
              permissionMode: message.permissionMode,
              cwd: message.cwd,
              authentication: message.apiKeySource,
              skills: message.skills,
              slashCommands: message.slash_commands,
              agents: message.agents ?? [],
              mcpServers: message.mcp_servers.map(({ name, status }) => ({ name, status })),
            },
          },
        ];
      case 'session_state_changed':
        return [
          {
            type: 'session.state_changed',
            payload: { sessionId, state: SESSION_STATES[message.state] },
          },
        ];
      case 'compact_boundary':
        return [
          {
            type: 'session.context_compacted',
            payload: { sessionId, trigger: message.compact_metadata.trigger },
          },
        ];
      case 'status':
        return message.compact_result === 'failed'
          ? [notice('compaction_failed', 'error', message.compact_error ?? '')]
          : [];
      case 'model_refusal_fallback':
        return [
          notice(
            'model_fallback',
            'warning',
            `${message.original_model} → ${message.fallback_model}`,
          ),
        ];
      case 'model_refusal_no_fallback':
        return [notice('model_refusal', 'error', message.content)];
      case 'memory_recall':
        return [notice('memory_recalled', 'info', String(message.memories.length))];
      case 'informational':
        return [
          notice(
            'engine_message',
            message.level === 'warning' ? 'warning' : 'info',
            message.content,
          ),
        ];
      case 'local_command_output':
        return [notice('command_output', 'info', message.content)];
      case 'task_started':
        if (isAgentTask(message)) {
          agentTasks.add(message.task_id);
          return [agentSpawned(message)];
        }
        if (!isActivity(message)) return [];
        if (message.is_backgrounded === true) return [backgroundStarted(message)];
        foregroundTasks.set(message.task_id, message);
        return [];
      case 'task_progress':
        if (!agentTasks.has(message.task_id)) return [];
        return [
          {
            type: 'agent.progress',
            payload: {
              sessionId,
              agentId: message.task_id,
              totalTokens: message.usage.total_tokens,
              toolUses: message.usage.tool_uses,
              durationMs: message.usage.duration_ms,
              lastToolName: message.last_tool_name ?? null,
              summary: message.summary ?? null,
            },
          },
        ];
      case 'task_notification':
        if (!agentTasks.has(message.task_id)) {
          return backgroundFinished(message.task_id, message.status, message.summary);
        }
        return [
          {
            type: 'agent.finished',
            payload: {
              sessionId,
              agentId: message.task_id,
              status: message.status,
              summary: message.summary,
            },
          },
        ];
      case 'task_updated': {
        const status = message.patch.status
          ? TERMINAL_TASK_STATUSES[message.patch.status]
          : undefined;
        if (!agentTasks.has(message.task_id)) {
          const waiting = foregroundTasks.get(message.task_id);
          if (waiting && message.patch.is_backgrounded === true)
            return [backgroundStarted(waiting)];
          return status
            ? backgroundFinished(message.task_id, status, message.patch.error ?? '')
            : [];
        }
        if (!status) return [];
        return [
          {
            type: 'agent.finished',
            payload: {
              sessionId,
              agentId: message.task_id,
              status,
              summary: message.patch.error ?? '',
            },
          },
        ];
      }
      default:
        return [];
    }
  }

  function agentSpawned(message: Extract<SDKMessage, { subtype: 'task_started' }>): DomainEvent {
    const requested = message.tool_use_id ? requestedAgents.get(message.tool_use_id) : undefined;
    return {
      type: 'agent.spawned',
      payload: {
        sessionId,
        agentId: message.task_id,
        toolUseId: message.tool_use_id ?? null,
        parentAgentId: message.parent_task_id ?? null,
        name: requested?.name ?? null,
        description: message.description,
        agentType: message.subagent_type ?? null,
        taskType: message.task_type ?? null,
        requestedModel: requested?.model ?? null,
        requestedEffort: requested?.effort ?? null,
        background: message.is_backgrounded === true,
      },
    };
  }

  function notice(code: EngineNoticeCode, level: NoticeLevel, text: string): DomainEvent {
    return {
      type: 'session.notice',
      payload: { sessionId, code, level, text: text.slice(0, MAX_NOTICE_CHARS) },
    };
  }

  function fromResult(message: Extract<SDKMessage, { type: 'result' }>): DomainEvent[] {
    const total = message.total_cost_usd;
    const costOfThisTurn = total >= totalReportedSoFar ? total - totalReportedSoFar : total;
    totalReportedSoFar = total;
    return [
      {
        type: 'turn.finished',
        payload: {
          sessionId,
          outcome: message.subtype,
          isError: message.is_error,
          result: message.subtype === 'success' ? message.result : message.errors.join('\n'),
          costUsd: costOfThisTurn,
          durationMs: message.duration_ms,
          turns: message.num_turns,
          inputTokens: message.usage.input_tokens,
          outputTokens: message.usage.output_tokens,
          answeredMessageIds: answeredBy(message),
          ...(saysTheLimitWasReached(message) ? { limitReached: true } : {}),
        },
      },
    ];
  }

  return {
    map(message) {
      switch (message.type) {
        case 'assistant':
          return fromAssistant(message);
        case 'user':
          return 'isReplay' in message ? [] : fromUser(message);
        case 'system':
          return fromSystem(message);
        case 'result':
          return fromResult(message);
        case 'rate_limit_event':
          return [
            {
              type: 'usage.rate_limited',
              payload: {
                sessionId,
                status: message.rate_limit_info.status,
                resetsAt: asIsoTime(message.rate_limit_info.resetsAt),
                limitType: message.rate_limit_info.rateLimitType ?? null,
                utilization: message.rate_limit_info.utilization ?? null,
                usingOverage: message.rate_limit_info.isUsingOverage === true,
              },
            },
          ];
        default:
          return [];
      }
    },
  };
}

interface ContentBlock {
  type: string;
  [key: string]: unknown;
}

interface ToolUseBlock extends ContentBlock {
  id: string;
  name: string;
  input: unknown;
}

interface ToolResultBlock extends ContentBlock {
  tool_use_id: string;
  content?: unknown;
  is_error?: unknown;
}

function answeredBy(message: Extract<SDKMessage, { type: 'result' }>): string[] {
  if (message.user_message_uuids) return message.user_message_uuids;
  return message.user_message_uuid ? [message.user_message_uuid] : [];
}

function saysTheLimitWasReached(message: Extract<SDKMessage, { type: 'result' }>): boolean {
  const texts = message.subtype === 'success' ? [message.result] : message.errors;
  return texts.some((text) =>
    USAGE_LIMIT_ERROR_PREFIXES.some((prefix) => text.trimStart().startsWith(prefix)),
  );
}

function isActivity(message: Extract<SDKMessage, { subtype: 'task_started' }>): boolean {
  return message.ambient !== true && message.skip_transcript !== true;
}

function isAgentTask(message: Extract<SDKMessage, { subtype: 'task_started' }>): boolean {
  return isActivity(message) && isAgentTaskType(message.task_type);
}

function requestedAgentOf(input: unknown): RequestedAgent {
  const fields = asRecord(input);
  return {
    name: nonEmptyString(fields.name),
    model: nonEmptyString(fields.model),
    effort: nonEmptyString(fields.effort),
  };
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function blocksOf(content: unknown): ContentBlock[] {
  if (!Array.isArray(content)) return [];
  return content.filter(
    (block): block is ContentBlock => isRecord(block) && typeof block.type === 'string',
  );
}

function isToolUse(block: ContentBlock): block is ToolUseBlock {
  return (
    block.type.endsWith('tool_use') &&
    typeof block.id === 'string' &&
    typeof block.name === 'string'
  );
}

function isToolResult(block: ContentBlock): block is ToolResultBlock {
  return block.type.endsWith('tool_result') && typeof block.tool_use_id === 'string';
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content))
    return content === undefined || content === null ? '' : JSON.stringify(content);
  return content
    .map((part) => {
      if (!isRecord(part)) return '';
      if (typeof part.text === 'string') return part.text;
      return typeof part.type === 'string' ? `[${part.type}]` : '';
    })
    .filter((part) => part.length > 0)
    .join('\n');
}

function boundedRecord(value: unknown): Record<string, unknown> | null {
  if (!isRecord(value)) return null;
  return JSON.stringify(value).length > MAX_STRUCTURED_RESULT_CHARS ? null : value;
}

function asRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function asIsoTime(epoch: number | undefined): string | null {
  if (epoch === undefined) return null;
  const milliseconds = epoch < EPOCH_MILLISECONDS_THRESHOLD ? epoch * 1000 : epoch;
  return new Date(milliseconds).toISOString();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
