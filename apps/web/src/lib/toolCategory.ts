export type ToolCategory =
  'read' | 'search' | 'change' | 'command' | 'web' | 'plan' | 'ask' | 'other';

const TASK_TOOL_PREFIX = 'Task';

const CATEGORIES: Partial<Record<string, ToolCategory>> = {
  Read: 'read',
  NotebookRead: 'read',
  Grep: 'search',
  Glob: 'search',
  LS: 'search',
  ToolSearch: 'search',
  Edit: 'change',
  MultiEdit: 'change',
  Write: 'change',
  NotebookEdit: 'change',
  Bash: 'command',
  BashOutput: 'command',
  KillShell: 'command',
  WebFetch: 'web',
  WebSearch: 'web',
  TodoWrite: 'plan',
  AskUserQuestion: 'ask',
};

export function categoryOf(toolName: string): ToolCategory {
  const known = CATEGORIES[toolName];
  if (known) return known;
  return toolName.startsWith(TASK_TOOL_PREFIX) ? 'plan' : 'other';
}

export const CATEGORY_ORDER: readonly ToolCategory[] = [
  'read',
  'search',
  'change',
  'command',
  'web',
  'plan',
  'ask',
  'other',
];
