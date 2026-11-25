import { isAbsolute, relative, resolve, sep } from 'node:path';
import type { CanUseTool, Options } from '@anthropic-ai/claude-agent-sdk';

export const READ_ONLY_TOOLS = ['Read', 'Glob', 'Grep'];

export const NEVER_WHILE_READING = [
  'Bash',
  'BashOutput',
  'KillShell',
  'Write',
  'Edit',
  'MultiEdit',
  'NotebookEdit',
  'WebFetch',
  'WebSearch',
  'Task',
  'Agent',
  'Skill',
  'SlashCommand',
  'TodoWrite',
  'ExitPlanMode',
];

const PATH_INPUTS = ['file_path', 'path', 'notebook_path'];

export function insideRoots(path: string, cwd: string, roots: string[]): boolean {
  const target = resolve(cwd, path);
  return [cwd, ...roots].some((root) => {
    const between = relative(resolve(root), target);
    return (
      between === '' ||
      (!between.startsWith(`..${sep}`) && between !== '..' && !isAbsolute(between))
    );
  });
}

export function readOnlyPermission(cwd: string, roots: string[]): CanUseTool {
  return (toolName, input) => {
    if (!READ_ONLY_TOOLS.includes(toolName)) {
      return Promise.resolve({
        behavior: 'deny',
        message: 'This session only reads files.',
      });
    }
    const paths = PATH_INPUTS.flatMap((name) => {
      const value = input[name];
      return typeof value === 'string' ? [value] : [];
    });
    const outside = paths.find((path) => !insideRoots(path, cwd, roots));
    return Promise.resolve(
      outside === undefined
        ? { behavior: 'allow', updatedInput: input }
        : { behavior: 'deny', message: `${outside} is outside the folders this session may read.` },
    );
  };
}

export function withReadOnlyToolset(options: Options, roots: string[]): Options {
  const cwd = options.cwd ?? process.cwd();
  const { hooks: _hooks, mcpServers: _servers, ...rest } = options;
  return {
    ...rest,
    permissionMode: 'default',
    settingSources: [],
    tools: READ_ONLY_TOOLS,
    allowedTools: [],
    disallowedTools: NEVER_WHILE_READING,
    mcpServers: {},
    strictMcpConfig: true,
    additionalDirectories: roots,
    canUseTool: readOnlyPermission(cwd, roots),
    persistSession: false,
  };
}
