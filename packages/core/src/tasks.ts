import type { FinishedTool } from './deliverables.ts';

export type AgentTaskStatus = 'pending' | 'in_progress' | 'completed';

export interface AgentTask {
  id: string;
  subject: string;
  activeForm: string | null;
  status: AgentTaskStatus;
  blockedBy: string[];
}

const TASK_STATUSES: readonly string[] = ['pending', 'in_progress', 'completed'];

export function applyToolToTasks(tasks: AgentTask[], tool: FinishedTool): AgentTask[] {
  switch (tool.name) {
    case 'TodoWrite':
      return fromTodoList(tool.input) ?? tasks;
    case 'TaskCreate':
      return withCreatedTask(tasks, tool);
    case 'TaskUpdate':
      return withUpdatedTask(tasks, tool.input);
    case 'TaskList':
      return tool.byMainAgent ? (asListedByTheEngine(tasks, tool.structured) ?? tasks) : tasks;
    case 'TaskGet':
      return withFetchedTask(tasks, tool.structured);
    default:
      return tasks;
  }
}

function fromTodoList(input: Record<string, unknown>): AgentTask[] | null {
  if (!Array.isArray(input.todos)) return null;
  return input.todos.flatMap((todo, index) => {
    if (!isRecord(todo) || typeof todo.content !== 'string') return [];
    return [
      {
        id: `todo-${index + 1}`,
        subject: todo.content,
        activeForm: typeof todo.activeForm === 'string' ? todo.activeForm : null,
        status: asStatus(todo.status) ?? 'pending',
        blockedBy: [],
      },
    ];
  });
}

function withCreatedTask(tasks: AgentTask[], tool: FinishedTool): AgentTask[] {
  const created = isRecord(tool.structured?.task) ? tool.structured.task : null;
  const id = typeof created?.id === 'string' ? created.id : null;
  if (!id || tasks.some((task) => task.id === id)) return tasks;
  const subject = typeof created?.subject === 'string' ? created.subject : tool.input.subject;
  return [
    ...tasks,
    {
      id,
      subject: typeof subject === 'string' ? subject : '',
      activeForm: typeof tool.input.activeForm === 'string' ? tool.input.activeForm : null,
      status: 'pending',
      blockedBy: [],
    },
  ];
}

function withUpdatedTask(tasks: AgentTask[], input: Record<string, unknown>): AgentTask[] {
  const taskId = typeof input.taskId === 'string' ? input.taskId : null;
  if (!taskId) return tasks;
  if (input.status === 'deleted') {
    return tasks
      .filter((task) => task.id !== taskId)
      .map((task) => ({ ...task, blockedBy: task.blockedBy.filter((id) => id !== taskId) }));
  }
  const blocks = stringList(input.addBlocks);
  return tasks.map((task) => {
    if (task.id === taskId) {
      return {
        ...task,
        subject: typeof input.subject === 'string' ? input.subject : task.subject,
        activeForm: typeof input.activeForm === 'string' ? input.activeForm : task.activeForm,
        status: asStatus(input.status) ?? task.status,
        blockedBy: unique([...task.blockedBy, ...stringList(input.addBlockedBy)]),
      };
    }
    if (blocks.includes(task.id)) {
      return { ...task, blockedBy: unique([...task.blockedBy, taskId]) };
    }
    return task;
  });
}

function asListedByTheEngine(
  known: AgentTask[],
  structured: Record<string, unknown> | null,
): AgentTask[] | null {
  if (!Array.isArray(structured?.tasks)) return null;
  const listed = structured.tasks.map((entry) => taskFrom(entry, known));
  return listed.every((task) => task !== null) ? listed : null;
}

function withFetchedTask(
  known: AgentTask[],
  structured: Record<string, unknown> | null,
): AgentTask[] {
  const fetched = taskFrom(structured?.task, known);
  if (!fetched) return known;
  return known.some((task) => task.id === fetched.id)
    ? known.map((task) => (task.id === fetched.id ? fetched : task))
    : [...known, fetched];
}

function taskFrom(entry: unknown, known: AgentTask[]): AgentTask | null {
  if (!isRecord(entry) || typeof entry.id !== 'string' || typeof entry.subject !== 'string') {
    return null;
  }
  const earlier = known.find((task) => task.id === entry.id);
  return {
    id: entry.id,
    subject: entry.subject,
    activeForm: earlier?.activeForm ?? null,
    status: asStatus(entry.status) ?? earlier?.status ?? 'pending',
    blockedBy: stringList(entry.blockedBy),
  };
}

export function readyTaskIds(tasks: AgentTask[]): string[] {
  const completed = new Set(
    tasks.filter((task) => task.status === 'completed').map((task) => task.id),
  );
  return tasks
    .filter((task) => task.status === 'pending' && task.blockedBy.every((id) => completed.has(id)))
    .map((task) => task.id);
}

function asStatus(value: unknown): AgentTaskStatus | null {
  return typeof value === 'string' && TASK_STATUSES.includes(value)
    ? (value as AgentTaskStatus)
    : null;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
