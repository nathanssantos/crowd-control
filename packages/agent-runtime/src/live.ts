import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { EngineActivity, LiveFrame } from '@crowd-control/protocol';

export function liveFrameOf(sessionId: string, message: SDKMessage): LiveFrame | null {
  if (message.type === 'stream_event') {
    return textFrame(sessionId, message.parent_tool_use_id, message.event);
  }
  if (message.type === 'tool_progress') {
    return activity(sessionId, message.parent_tool_use_id, {
      kind: 'tool_progress',
      toolUseId: message.tool_use_id,
      toolName: message.tool_name,
      elapsedSeconds: message.elapsed_time_seconds,
    });
  }
  if (message.type !== 'system') return null;
  const systemActivity = activityOfSystem(message);
  return systemActivity ? activity(sessionId, null, systemActivity) : null;
}

function activityOfSystem(message: Extract<SDKMessage, { type: 'system' }>): EngineActivity | null {
  switch (message.subtype) {
    case 'status':
      if (message.status === 'compacting') return { kind: 'compacting', phase: 'started' };
      if (message.compact_result) {
        return {
          kind: 'compacting',
          phase: message.compact_result === 'success' ? 'finished' : 'failed',
        };
      }
      return message.status === 'requesting' ? { kind: 'requesting' } : { kind: 'idle' };
    case 'thinking_tokens':
      return { kind: 'thinking', tokens: message.estimated_tokens };
    case 'api_retry':
      return {
        kind: 'api_retry',
        attempt: message.attempt,
        maxRetries: message.max_retries,
        retryDelayMs: message.retry_delay_ms,
        status: message.error_status,
      };
    case 'hook_started':
      return {
        kind: 'hook',
        phase: 'started',
        name: message.hook_name,
        event: message.hook_event,
        outcome: null,
      };
    case 'hook_response':
      return {
        kind: 'hook',
        phase: 'finished',
        name: message.hook_name,
        event: message.hook_event,
        outcome: message.outcome,
      };
    case 'notification':
      return { kind: 'notification', text: message.text, priority: message.priority };
    default:
      return null;
  }
}

function textFrame(
  sessionId: string,
  agentToolUseId: string | null,
  event: unknown,
): LiveFrame | null {
  if (!isRecord(event) || event.type !== 'content_block_delta' || !isRecord(event.delta))
    return null;
  const { delta } = event;
  if (delta.type === 'text_delta' && typeof delta.text === 'string' && delta.text.length > 0) {
    return { live: 'text', sessionId, agentToolUseId, kind: 'text', text: delta.text };
  }
  if (
    delta.type === 'thinking_delta' &&
    typeof delta.thinking === 'string' &&
    delta.thinking.length > 0
  ) {
    return { live: 'text', sessionId, agentToolUseId, kind: 'thinking', text: delta.thinking };
  }
  return null;
}

function activity(
  sessionId: string,
  agentToolUseId: string | null,
  engineActivity: EngineActivity,
): LiveFrame {
  return { live: 'activity', sessionId, agentToolUseId, activity: engineActivity };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
