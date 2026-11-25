import { applyToTranscript, emptyTranscript, type TranscriptState } from '@crowd-control/core';
import type { DomainEvent } from '@crowd-control/protocol';
import { envelopes } from './fixtures.ts';

export function transcriptOf(events: DomainEvent[]): TranscriptState {
  return envelopes(events).reduce(applyToTranscript, emptyTranscript('s1'));
}

export function toolStarted(
  toolUseId: string,
  name: string,
  input: Record<string, unknown>,
  agentToolUseId: string | null = null,
): DomainEvent {
  return {
    type: 'tool.started',
    payload: { sessionId: 's1', toolUseId, agentToolUseId, name, input },
  };
}

export function toolFinished(
  toolUseId: string,
  output: string,
  options: { structured?: Record<string, unknown>; isError?: boolean; truncated?: boolean } = {},
): DomainEvent {
  return {
    type: 'tool.finished',
    payload: {
      sessionId: 's1',
      toolUseId,
      isError: options.isError ?? false,
      output,
      truncated: options.truncated ?? false,
      structured: options.structured ?? null,
    },
  };
}

export function assistantSaid(
  messageId: string,
  text: string,
  agentToolUseId: string | null = null,
): DomainEvent {
  return {
    type: 'message.assistant',
    payload: { sessionId: 's1', messageId, agentToolUseId, kind: 'text', text },
  };
}

export function agentSpawned(
  agentId: string,
  toolUseId: string,
  parentAgentId: string | null = null,
): DomainEvent {
  return {
    type: 'agent.spawned',
    payload: {
      sessionId: 's1',
      agentId,
      toolUseId,
      parentAgentId,
      name: null,
      description: `work of ${agentId}`,
      agentType: 'code-review',
      taskType: 'local_agent',
      requestedModel: 'model-x',
      requestedEffort: null,
      background: false,
    },
  };
}
