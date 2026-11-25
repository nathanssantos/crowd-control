import type { Options } from '@anthropic-ai/claude-agent-sdk';
import { describe, expect, it } from 'vitest';
import {
  insideRoots,
  NEVER_WHILE_READING,
  readOnlyPermission,
  withReadOnlyToolset,
} from './read-only.ts';

const CWD = '/data/triage';
const ROOTS = ['/projects/shop', '/projects/stock'];
const signal = new AbortController().signal;
const context = {
  signal,
  toolUseID: 't1',
  requestId: 'r1',
  suggestions: [],
} as unknown as Parameters<ReturnType<typeof readOnlyPermission>>[2];

describe('a session that only reads', () => {
  it('gets the three reading tools, no shell, no writing, no servers and no hooks', () => {
    const base: Options = {
      cwd: CWD,
      permissionMode: 'auto',
      tools: { type: 'preset', preset: 'claude_code' },
      allowedTools: ['TaskCreate'],
      mcpServers: {
        panel: { type: 'sdk', name: 'panel', instance: {} },
      } as unknown as Options['mcpServers'],
      hooks: { PreToolUse: [] },
      settingSources: ['user', 'project', 'local'],
    };
    const options = withReadOnlyToolset(base, ROOTS);
    expect(options).toMatchObject({
      permissionMode: 'default',
      settingSources: [],
      tools: ['Read', 'Glob', 'Grep'],
      allowedTools: [],
      mcpServers: {},
      strictMcpConfig: true,
      additionalDirectories: ROOTS,
      persistSession: false,
    });
    expect(options.disallowedTools).toEqual(
      expect.arrayContaining(['Bash', 'Write', 'Edit', 'WebFetch']),
    );
    expect(options.hooks).toBeUndefined();
    expect(NEVER_WHILE_READING).not.toContain('Read');
  });

  it('a path inside a registered project may be read, one beside it may not', () => {
    expect(insideRoots('/projects/shop/src/app.ts', CWD, ROOTS)).toBe(true);
    expect(insideRoots('/projects/shopping/secret', CWD, ROOTS)).toBe(false);
    expect(insideRoots('../../etc/passwd', CWD, ROOTS)).toBe(false);
    expect(insideRoots('notes.md', CWD, ROOTS)).toBe(true);
  });

  it('a read outside the projects is denied, with the reason', async () => {
    const decide = readOnlyPermission(CWD, ROOTS);
    expect(
      await decide('Read', { file_path: '/Users/someone/.ssh/id_rsa' }, context),
    ).toMatchObject({
      behavior: 'deny',
    });
    expect(await decide('Grep', { pattern: 'x', path: '/projects/stock' }, context)).toMatchObject({
      behavior: 'allow',
    });
  });

  it('a tool that is not a reading tool is denied even if the engine asks', async () => {
    const decide = readOnlyPermission(CWD, ROOTS);
    expect(await decide('Bash', { command: 'ls' }, context)).toEqual({
      behavior: 'deny',
      message: 'This session only reads files.',
    });
  });
});
