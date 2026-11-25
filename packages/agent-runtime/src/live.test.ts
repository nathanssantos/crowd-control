import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { describe, expect, it } from 'vitest';
import { liveFrameOf } from './live.ts';

function sdk(message: Record<string, unknown>): SDKMessage {
  return {
    uuid: '00000000-0000-4000-8000-000000000001',
    session_id: 'claude-1',
    ...message,
  } as unknown as SDKMessage;
}

function streamEvent(
  event: Record<string, unknown>,
  parentToolUseId: string | null = null,
): SDKMessage {
  return sdk({ type: 'stream_event', event, parent_tool_use_id: parentToolUseId });
}

describe('text being written', () => {
  it('a piece of the answer is reported as it is written', () => {
    const frame = liveFrameOf(
      's1',
      streamEvent({
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: 'Chec' },
      }),
    );
    expect(frame).toEqual({
      live: 'text',
      sessionId: 's1',
      agentToolUseId: null,
      kind: 'text',
      text: 'Chec',
    });
  });

  it('a piece of the reasoning is reported as thinking', () => {
    const frame = liveFrameOf(
      's1',
      streamEvent({
        type: 'content_block_delta',
        delta: { type: 'thinking_delta', thinking: 'Hm' },
      }),
    );
    expect(frame).toMatchObject({ live: 'text', kind: 'thinking', text: 'Hm' });
  });

  it('a piece written by a subagent carries the call that spawned it', () => {
    const frame = liveFrameOf(
      's1',
      streamEvent(
        { type: 'content_block_delta', delta: { type: 'text_delta', text: 'ok' } },
        'call-1',
      ),
    );
    expect(frame?.agentToolUseId).toBe('call-1');
  });

  it('the pieces of a tool input being typed are not text for the person', () => {
    const frame = liveFrameOf(
      's1',
      streamEvent({
        type: 'content_block_delta',
        delta: { type: 'input_json_delta', partial_json: '{' },
      }),
    );
    expect(frame).toBeNull();
  });
});

describe('what the engine is doing right now', () => {
  it('the start of a compaction is reported', () => {
    const frame = liveFrameOf(
      's1',
      sdk({ type: 'system', subtype: 'status', status: 'compacting' }),
    );
    expect(frame).toMatchObject({
      live: 'activity',
      activity: { kind: 'compacting', phase: 'started' },
    });
  });

  it('the end of a compaction says whether it worked', () => {
    const finished = liveFrameOf(
      's1',
      sdk({ type: 'system', subtype: 'status', status: null, compact_result: 'success' }),
    );
    const failed = liveFrameOf(
      's1',
      sdk({ type: 'system', subtype: 'status', status: null, compact_result: 'failed' }),
    );
    expect(finished).toMatchObject({ activity: { kind: 'compacting', phase: 'finished' } });
    expect(failed).toMatchObject({ activity: { kind: 'compacting', phase: 'failed' } });
  });

  it('a status without anything going on clears the activity', () => {
    const frame = liveFrameOf('s1', sdk({ type: 'system', subtype: 'status', status: null }));
    expect(frame).toMatchObject({ activity: { kind: 'idle' } });
  });

  it('the thinking token count is reported', () => {
    const frame = liveFrameOf(
      's1',
      sdk({
        type: 'system',
        subtype: 'thinking_tokens',
        estimated_tokens: 1200,
        estimated_tokens_delta: 80,
      }),
    );
    expect(frame).toMatchObject({ activity: { kind: 'thinking', tokens: 1200 } });
  });

  it('a long running tool reports how long it has been running, under its agent', () => {
    const frame = liveFrameOf(
      's1',
      sdk({
        type: 'tool_progress',
        tool_use_id: 't1',
        tool_name: 'Bash',
        parent_tool_use_id: 'call-1',
        elapsed_time_seconds: 35,
      }),
    );
    expect(frame).toEqual({
      live: 'activity',
      sessionId: 's1',
      agentToolUseId: 'call-1',
      activity: { kind: 'tool_progress', toolUseId: 't1', toolName: 'Bash', elapsedSeconds: 35 },
    });
  });

  it('a retry of the model call says which attempt it is and how long it waits', () => {
    const frame = liveFrameOf(
      's1',
      sdk({
        type: 'system',
        subtype: 'api_retry',
        attempt: 2,
        max_retries: 10,
        retry_delay_ms: 4000,
        error_status: 529,
        error: 'overloaded',
      }),
    );
    expect(frame).toMatchObject({
      activity: { kind: 'api_retry', attempt: 2, maxRetries: 10, retryDelayMs: 4000, status: 529 },
    });
  });

  it('a hook reports when it starts and how it ended', () => {
    const started = liveFrameOf(
      's1',
      sdk({
        type: 'system',
        subtype: 'hook_started',
        hook_id: 'h1',
        hook_name: 'lint',
        hook_event: 'PostToolUse',
      }),
    );
    const finished = liveFrameOf(
      's1',
      sdk({
        type: 'system',
        subtype: 'hook_response',
        hook_id: 'h1',
        hook_name: 'lint',
        hook_event: 'PostToolUse',
        output: '',
        stdout: '',
        stderr: '',
        outcome: 'error',
      }),
    );
    expect(started).toMatchObject({ activity: { kind: 'hook', phase: 'started', name: 'lint' } });
    expect(finished).toMatchObject({
      activity: { kind: 'hook', phase: 'finished', outcome: 'error' },
    });
  });

  it('a finished message is not a live frame', () => {
    const frame = liveFrameOf(
      's1',
      sdk({ type: 'assistant', message: { content: [] }, parent_tool_use_id: null }),
    );
    expect(frame).toBeNull();
  });
});
