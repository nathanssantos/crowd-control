import { describe, expect, it } from 'vitest';
import type { FinishedTool } from './deliverables.ts';
import { FIXTURE_TIME } from './fixtures.ts';
import { type AgentTask, applyToolToTasks, readyTaskIds } from './tasks.ts';

function tool(
  name: string,
  input: Record<string, unknown>,
  structured: Record<string, unknown> | null = null,
  byMainAgent = true,
): FinishedTool {
  return {
    toolUseId: `${name}-1`,
    name,
    input,
    output: '',
    structured,
    byMainAgent,
    isError: false,
    at: FIXTURE_TIME,
  };
}

function created(id: string, subject: string): FinishedTool {
  return tool('TaskCreate', { subject, activeForm: `Doing ${subject}` }, { task: { id, subject } });
}

function after(...tools: FinishedTool[]): AgentTask[] {
  return tools.reduce<AgentTask[]>(applyToolToTasks, []);
}

function summary(tasks: AgentTask[]): [string, string, string, string[]][] {
  return tasks.map((task) => [task.id, task.subject, task.status, task.blockedBy]);
}

describe('a plan that changes in the middle of the work', () => {
  const plan = [created('1', 'Survey'), created('2', 'API'), created('3', 'Screen')];

  it('a step that was dropped leaves the list, and nothing keeps waiting on it', () => {
    const tasks = after(
      ...plan,
      tool('TaskUpdate', { taskId: '3', addBlockedBy: ['2'] }),
      tool('TaskUpdate', { taskId: '2', status: 'deleted' }),
    );
    expect(summary(tasks)).toEqual([
      ['1', 'Survey', 'pending', []],
      ['3', 'Screen', 'pending', []],
    ]);
  });

  it('a step renamed, a step added and a dependency added all show at once', () => {
    const tasks = after(
      ...plan,
      tool('TaskUpdate', { taskId: '1', status: 'completed' }),
      tool('TaskUpdate', { taskId: '2', subject: 'API with paging' }),
      created('4', 'Docs'),
      tool('TaskUpdate', { taskId: '4', addBlockedBy: ['2', '3'] }),
    );
    expect(summary(tasks)).toEqual([
      ['1', 'Survey', 'completed', []],
      ['2', 'API with paging', 'pending', []],
      ['3', 'Screen', 'pending', []],
      ['4', 'Docs', 'pending', ['2', '3']],
    ]);
    expect(readyTaskIds(tasks)).toEqual(['2', '3']);
  });

  it('a whole new todo list replaces the old one', () => {
    const tasks = after(
      tool('TodoWrite', { todos: [{ content: 'Old plan', status: 'pending' }] }),
      tool('TodoWrite', {
        todos: [
          { content: 'New plan, part one', status: 'in_progress', activeForm: 'Doing part one' },
          { content: 'New plan, part two', status: 'pending' },
        ],
      }),
    );
    expect(tasks.map((task) => [task.subject, task.status])).toEqual([
      ['New plan, part one', 'in_progress'],
      ['New plan, part two', 'pending'],
    ]);
  });
});

describe('the list as the engine has it', () => {
  const listed = {
    tasks: [
      { id: '1', subject: 'Survey', status: 'completed', blockedBy: [] },
      { id: '3', subject: 'Screen, redone', status: 'in_progress', blockedBy: [] },
      { id: '9', subject: 'A step the panel never saw', status: 'pending', blockedBy: ['3'] },
    ],
  };

  it('when the agent lists its tasks, the panel takes that list as the truth', () => {
    const tasks = after(
      created('1', 'Survey'),
      created('2', 'API'),
      created('3', 'Screen'),
      tool('TaskList', {}, listed),
    );
    expect(summary(tasks)).toEqual([
      ['1', 'Survey', 'completed', []],
      ['3', 'Screen, redone', 'in_progress', []],
      ['9', 'A step the panel never saw', 'pending', ['3']],
    ]);
    expect(tasks.find((task) => task.id === '3')?.activeForm).toBe('Doing Screen');
  });

  it('a conversation picked up from the history gets its steps from the first listing', () => {
    expect(summary(after(tool('TaskList', {}, listed)))).toHaveLength(3);
  });

  it('a listing made by a subagent does not replace the list of the session', () => {
    const tasks = after(created('1', 'Survey'), tool('TaskList', {}, { tasks: [] }, false));
    expect(summary(tasks)).toEqual([['1', 'Survey', 'pending', []]]);
  });

  it('a listing the panel cannot read changes nothing', () => {
    const before = after(created('1', 'Survey'));
    expect(applyToolToTasks(before, tool('TaskList', {}, null))).toBe(before);
    expect(applyToolToTasks(before, tool('TaskList', {}, { tasks: [{ id: 7 }] }))).toBe(before);
  });

  it('one task fetched from the engine corrects that task, or adds it when the panel did not have it', () => {
    const fetched = (id: string) =>
      tool(
        'TaskGet',
        { taskId: id },
        {
          task: {
            id,
            subject: 'As the engine has it',
            status: 'completed',
            blockedBy: [],
            blocks: [],
          },
        },
      );
    const tasks = after(created('1', 'Survey'), fetched('1'), fetched('5'));
    expect(summary(tasks)).toEqual([
      ['1', 'As the engine has it', 'completed', []],
      ['5', 'As the engine has it', 'completed', []],
    ]);
  });

  it('a fetch that found no task changes nothing', () => {
    const before = after(created('1', 'Survey'));
    expect(applyToolToTasks(before, tool('TaskGet', { taskId: '8' }, { task: null }))).toBe(before);
  });
});
