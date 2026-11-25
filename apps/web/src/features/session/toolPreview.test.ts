import { describe, expect, it } from 'vitest';
import { conversationSegments, type ConversationNode } from './conversationTree.ts';
import { clippedLines, toolPreview } from './toolPreview.ts';

function kinds(name: string, input: Record<string, unknown>) {
  return toolPreview(name, input).map((block) => [block.kind, block.text]);
}

describe('meaningful part of a tool call', () => {
  it('a command shows the command', () => {
    expect(kinds('Bash', { command: 'gh pr view 12', description: 'x' })).toEqual([
      ['code', 'gh pr view 12'],
    ]);
  });

  it('an edit shows the file, what leaves and what enters', () => {
    expect(kinds('Edit', { file_path: 'a.ts', old_string: 'old', new_string: 'new' })).toEqual([
      ['code', 'a.ts'],
      ['removed', 'old'],
      ['added', 'new'],
    ]);
  });

  it('a written file shows the file and the start of its content', () => {
    expect(kinds('Write', { file_path: 'a.md', content: '# Title' })).toEqual([
      ['code', 'a.md'],
      ['added', '# Title'],
    ]);
  });

  it('a search shows the pattern and where it looked', () => {
    expect(kinds('Grep', { pattern: 'TODO', path: 'src' })).toEqual([
      ['code', 'TODO'],
      ['code', 'src'],
    ]);
  });

  it('a subagent call shows what was asked', () => {
    expect(kinds('Agent', { description: 'd', prompt: 'Read the reports.' })).toEqual([
      ['text', 'Read the reports.'],
    ]);
  });

  it('a skill shows its name and arguments', () => {
    expect(kinds('Skill', { skill: 'deliver', args: 'ABC-1' })).toEqual([
      ['code', 'deliver ABC-1'],
    ]);
  });

  it('a read shows the file', () => {
    expect(kinds('Read', { file_path: 'a.ts' })).toEqual([['code', 'a.ts']]);
  });

  it('a tool the panel does not know has no preview', () => {
    expect(kinds('WebFetch', { url: 'https://example.test' })).toEqual([]);
  });

  it('a known tool without its field has no preview', () => {
    expect(kinds('Bash', {})).toEqual([]);
    expect(kinds('Skill', {})).toEqual([]);
  });

  it('a long text is cut at the line limit with a mark', () => {
    expect(clippedLines('a\nb\nc\nd', 2)).toBe('a\nb\n…');
    expect(clippedLines('a\nb', 2)).toBe('a\nb');
  });
});

describe('segments of a conversation', () => {
  function node(id: string, kind: 'tool' | 'assistant'): ConversationNode {
    const item =
      kind === 'tool'
        ? {
            kind,
            id,
            at: '',
            name: 'Bash',
            input: {},
            agentToolUseId: null,
            status: 'done' as const,
            output: '',
            truncated: false,
            finishedAt: null,
          }
        : { kind, id, at: '', text: id, agentToolUseId: null };
    return { item, children: [] };
  }

  function shape(nodes: ConversationNode[], alone: string[] = []) {
    return conversationSegments(nodes, (candidate) => alone.includes(candidate.item.id)).map(
      (segment) =>
        segment.kind === 'actions'
          ? segment.nodes.map((entry) => entry.item.id)
          : segment.node.item.id,
    );
  }

  it('a single tool call stays a single row', () => {
    expect(shape([node('t1', 'tool')])).toEqual(['t1']);
  });

  it('tool calls in a row become one group', () => {
    expect(shape([node('t1', 'tool'), node('t2', 'tool'), node('m1', 'assistant')])).toEqual([
      ['t1', 't2'],
      'm1',
    ]);
  });

  it('text splits the tool calls around it', () => {
    expect(shape([node('t1', 'tool'), node('m1', 'assistant'), node('t2', 'tool')])).toEqual([
      't1',
      'm1',
      't2',
    ]);
  });

  it('a tool call that stands alone splits the group around it', () => {
    expect(
      shape(
        [node('t1', 'tool'), node('t2', 'tool'), node('agent', 'tool'), node('t3', 'tool')],
        ['agent'],
      ),
    ).toEqual([['t1', 't2'], 'agent', 't3']);
  });
});
