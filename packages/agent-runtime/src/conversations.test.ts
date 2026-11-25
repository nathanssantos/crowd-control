import type { SessionMessage } from '@anthropic-ai/claude-agent-sdk';
import { describe, expect, it } from 'vitest';
import { historyEvents, MAX_HISTORY_TEXT_CHARS } from './conversations.ts';

let counter = 0;

function recorded(
  type: SessionMessage['type'],
  message: unknown,
  parentToolUseId: string | null = null,
): SessionMessage {
  counter += 1;
  return {
    type,
    uuid: `uuid-${String(counter)}`,
    session_id: 'claude-old',
    message,
    parent_tool_use_id: parentToolUseId,
    parent_agent_id: null,
  };
}

const person = (content: unknown) => recorded('user', { role: 'user', content });
const agent = (content: unknown[], parent: string | null = null) =>
  recorded('assistant', { role: 'assistant', model: 'model-main-5', content }, parent);

describe('history of an adopted conversation', () => {
  it('what the person and the agent said comes back in order', () => {
    const events = historyEvents(
      's1',
      [person('Finish this'), agent([{ type: 'text', text: 'On it.' }])],
      50,
    );
    expect(events.map((event) => event.type)).toEqual([
      'session.notice',
      'message.user',
      'agent.observed',
      'message.assistant',
    ]);
    expect(events[1]).toMatchObject({ payload: { text: 'Finish this', requestId: null } });
  });

  it('a tool call and its result become a started and a finished tool', () => {
    const events = historyEvents(
      's1',
      [
        agent([{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }]),
        person([{ type: 'tool_result', tool_use_id: 't1', content: 'a.ts' }]),
      ],
      50,
    );
    expect(events.map((event) => event.type)).toEqual([
      'session.notice',
      'agent.observed',
      'tool.started',
      'tool.finished',
    ]);
  });

  it('only the most recent messages are imported and the notice says how many', () => {
    const messages = Array.from({ length: 5 }, (_, index) => person(`message ${String(index)}`));
    const events = historyEvents('s1', messages, 2);
    expect(events[0]).toMatchObject({
      type: 'session.notice',
      payload: { code: 'history_imported', text: '2/5' },
    });
    expect(events.filter((event) => event.type === 'message.user')).toHaveLength(2);
    expect(events.at(-1)).toMatchObject({ payload: { text: 'message 4' } });
  });

  it('an image the person sent is shown as a mark, not as data', () => {
    const events = historyEvents(
      's1',
      [
        person([
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
          { type: 'text', text: 'Finish this:' },
        ]),
      ],
      50,
    );
    expect(events[1]).toMatchObject({ payload: { text: '[image]\nFinish this:' } });
    expect(JSON.stringify(events)).not.toContain('AAAA');
  });

  it('a very long message is cut', () => {
    const events = historyEvents('s1', [person('x'.repeat(MAX_HISTORY_TEXT_CHARS + 10))], 50);
    const text = events[1]?.type === 'message.user' ? events[1].payload.text : '';
    expect(text).toHaveLength(MAX_HISTORY_TEXT_CHARS + 1);
  });

  it('the prompt the agent wrote for a subagent is not shown as said by the person', () => {
    const events = historyEvents(
      's1',
      [recorded('user', { role: 'user', content: 'Review it' }, 'call-1')],
      50,
    );
    expect(events.map((event) => event.type)).toEqual(['session.notice']);
  });

  it('system entries of the transcript are left out', () => {
    const events = historyEvents('s1', [recorded('system', { subtype: 'compact_boundary' })], 50);
    expect(events.map((event) => event.type)).toEqual(['session.notice']);
  });
});
