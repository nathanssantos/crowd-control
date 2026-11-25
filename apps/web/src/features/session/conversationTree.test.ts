import { applyToTranscript, emptyTranscript } from '@crowd-control/core';
import { type DomainEvent, ESTIMATE_TOOL, HAND_OVER_TOOL } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { envelopes } from '../../testing/fixtures.ts';
import { type ConversationNode, conversationTree } from './conversationTree.ts';

function tool(toolUseId: string, name: string, agentToolUseId: string | null): DomainEvent {
  return {
    type: 'tool.started',
    payload: { sessionId: 's1', toolUseId, agentToolUseId, name, input: {} },
  };
}

function said(messageId: string, agentToolUseId: string | null): DomainEvent {
  return {
    type: 'message.assistant',
    payload: { sessionId: 's1', messageId, agentToolUseId, kind: 'text', text: messageId },
  };
}

function treeOf(events: DomainEvent[]): ConversationNode[] {
  const transcript = envelopes(events).reduce(applyToTranscript, emptyTranscript('s1'));
  return conversationTree(transcript.items);
}

function outline(nodes: ConversationNode[]): unknown[] {
  return nodes.map((node) =>
    node.children.length === 0 ? node.item.id : [node.item.id, outline(node.children)],
  );
}

describe('conversation tree', () => {
  it('items of the main agent stay at the top in order', () => {
    const tree = treeOf([tool('t1', 'Bash', null), tool('t2', 'Read', null)]);
    expect(outline(tree)).toEqual(['t1', 't2']);
  });

  it('items of a subagent go inside the tool call that spawned it', () => {
    const tree = treeOf([
      tool('agent-a', 'Agent', null),
      tool('agent-b', 'Agent', null),
      tool('b1', 'Bash', 'agent-b'),
      tool('a1', 'Read', 'agent-a'),
      tool('t9', 'Bash', null),
    ]);
    expect(outline(tree)).toEqual([['agent-a', ['a1']], ['agent-b', ['b1']], 't9']);
  });

  it('a subagent spawned by a subagent nests one level deeper', () => {
    const tree = treeOf([
      tool('agent-a', 'Agent', null),
      tool('agent-c', 'Agent', 'agent-a'),
      tool('c1', 'Read', 'agent-c'),
    ]);
    expect(outline(tree)).toEqual([['agent-a', [['agent-c', ['c1']]]]]);
  });

  it('text written by a subagent goes inside its tool call too', () => {
    const tree = treeOf([tool('agent-a', 'Agent', null), said('m1', 'agent-a')]);
    expect(tree[0]?.children.map((child) => child.item.kind)).toEqual(['assistant']);
  });

  it.each([ESTIMATE_TOOL, HAND_OVER_TOOL])(
    'a call of the panel tool %s has no line: the header and the card already say it',
    (name) => {
      const tree = treeOf([tool('t1', 'Bash', null), tool('t2', name, null)]);
      expect(outline(tree)).toEqual(['t1']);
    },
  );

  it('a call of a panel tool that failed keeps its line, so the failure shows', () => {
    const tree = treeOf([
      tool('t1', HAND_OVER_TOOL, null),
      {
        type: 'tool.finished',
        payload: {
          sessionId: 's1',
          toolUseId: 't1',
          isError: true,
          output: 'No such file.',
          truncated: false,
          structured: null,
        },
      },
    ]);
    expect(outline(tree)).toEqual(['t1']);
  });

  it('an item whose spawning tool call is unknown stays at the top', () => {
    const tree = treeOf([tool('orphan', 'Bash', 'never-seen')]);
    expect(outline(tree)).toEqual(['orphan']);
  });
});
