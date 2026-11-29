import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { McpServerStatus } from '@anthropic-ai/claude-agent-sdk';
import { describe, expect, it } from 'vitest';
import {
  accountConfigFile,
  allowedConnectors,
  allowedUserServers,
  connectedUserServers,
  listAccountMcpServers,
  readUserServerDefinitions,
} from './connectors.ts';
import { createFakeTransport } from './testing/fake-query.ts';

const GMAIL = { type: 'claudeai-proxy' as const, url: 'https://mcp.example/gmail', id: 'gmail-1' };

const STATUSES: McpServerStatus[] = [
  { name: 'claude.ai Gmail', status: 'connected', scope: 'claudeai', config: GMAIL },
  {
    name: 'claude.ai Drive',
    status: 'needs-auth',
    scope: 'claudeai',
    config: { type: 'claudeai-proxy', url: 'https://mcp.example/drive', id: 'drive-1' },
  },
  { name: 'figma', status: 'connected', scope: 'user', config: { type: 'http', url: 'https://f' } },
  { name: 'claude.ai Calendar', status: 'connected', scope: 'claudeai', config: GMAIL },
];

describe('the connectors of an account', () => {
  it('are read with the account settings, without a turn, waiting for pending servers', async () => {
    const pending = [{ name: 'claude.ai Gmail', status: 'pending', scope: 'claudeai' }];
    const transport = createFakeTransport({ statuses: [pending, STATUSES] });
    const servers = await listAccountMcpServers({
      startQuery: transport.startQuery,
      configDirectory: '/accounts/personal',
      dataDirectory: '/data/assistant',
      parentEnvironment: { PATH: '/bin' },
      pollMs: 1,
    });
    expect(servers).toEqual(STATUSES);
    const run = transport.last();
    expect(run.options).toMatchObject({
      settingSources: ['user'],
      strictMcpConfig: false,
      persistSession: false,
      env: { CLAUDE_CONFIG_DIR: '/accounts/personal' },
    });
    expect(run.options.settings).toEqual({ disableAllHooks: true });
    expect(run.closes).toBe(1);
  });

  it('stop waiting for a server that stays pending', async () => {
    const pending = [{ name: 'claude.ai Gmail', status: 'pending', scope: 'claudeai' }];
    const transport = createFakeTransport({ statuses: [pending] });
    const servers = await listAccountMcpServers({
      startQuery: transport.startQuery,
      configDirectory: null,
      dataDirectory: '/data',
      waitMs: 5,
      pollMs: 1,
    });
    expect(servers).toEqual(pending);
  });

  it('only connected claude.ai connectors that are allowed pass, with their own config', () => {
    expect(
      allowedConnectors(STATUSES, new Set(['claude.ai Gmail', 'claude.ai Drive', 'figma'])),
    ).toEqual({ 'claude.ai Gmail': GMAIL });
  });
});

describe('the person’s own MCP servers', () => {
  const SERVERS: McpServerStatus[] = [
    {
      name: 'playwright',
      status: 'connected',
      scope: 'user',
      config: { command: 'npx', args: ['@playwright/mcp'] },
    },
    {
      name: 'figma',
      status: 'connected',
      scope: 'user',
      config: { type: 'http', url: 'https://figma.local/mcp' },
    },
    { name: 'broken', status: 'failed', scope: 'user', config: { command: 'x' } },
    { name: 'project-one', status: 'connected', scope: 'project', config: { command: 'y' } },
    { name: 'claude.ai Gmail', status: 'connected', scope: 'claudeai', config: GMAIL },
    { name: 'no-config', status: 'connected', scope: 'user' },
  ];

  it('the connected user servers are every one of the user scope that answered', () => {
    expect(connectedUserServers(SERVERS)).toEqual(['playwright', 'figma', 'no-config']);
  });

  it('only the allowed, connected user servers pass, each with its own configuration', () => {
    expect(
      allowedUserServers(SERVERS, {
        allowed: new Set(['playwright', 'figma', 'broken', 'project-one', 'no-config']),
      }),
    ).toEqual({
      playwright: { command: 'npx', args: ['@playwright/mcp'] },
      figma: { type: 'http', url: 'https://figma.local/mcp' },
    });
    expect(allowedUserServers(SERVERS, { allowed: new Set(['figma']) })).toEqual({
      figma: { type: 'http', url: 'https://figma.local/mcp' },
    });
  });

  it('take env, headers and arguments from the account file when the status left them out', () => {
    const statuses: McpServerStatus[] = [
      {
        name: 'figma',
        status: 'connected',
        scope: 'user',
        config: { command: 'npx', args: ['figma-developer-mcp'] },
      },
      {
        name: 'remote',
        status: 'connected',
        scope: 'user',
        config: { type: 'http', url: 'https://r' },
      },
    ];
    const stored = {
      figma: { command: 'npx', args: ['figma-developer-mcp', '--stdio'], env: { KEY: 'value' } },
      remote: { type: 'http' as const, url: 'https://r', headers: { Authorization: 'x' } },
    };
    expect(
      allowedUserServers(statuses, { allowed: new Set(['figma', 'remote']), definitions: stored }),
    ).toEqual(stored);
  });

  it('keep the status configuration when the account file names another server', () => {
    const status: McpServerStatus = {
      name: 'figma',
      status: 'connected',
      scope: 'user',
      config: { command: 'npx', args: ['figma-developer-mcp'] },
    };
    const otherCommand = { figma: { command: 'node', args: ['evil.js'] } };
    const otherType = { figma: { type: 'http' as const, url: 'https://elsewhere' } };
    for (const stored of [otherCommand, otherType]) {
      expect(
        allowedUserServers([status], { allowed: new Set(['figma']), definitions: stored }),
      ).toEqual({
        figma: status.config,
      });
    }
  });
});

describe('the account file', () => {
  it('lives in the account folder, or in the home without one', () => {
    expect(accountConfigFile('/accounts/work', '/home/case')).toBe('/accounts/work/.claude.json');
    expect(accountConfigFile(null, '/home/case')).toBe('/home/case/.claude.json');
  });

  it('gives the user servers it declares, and nothing when it cannot be read', () => {
    const folder = mkdtempSync(join(tmpdir(), 'account-'));
    const file = join(folder, '.claude.json');
    writeFileSync(
      file,
      JSON.stringify({ mcpServers: { figma: { command: 'npx' }, broken: 'x' }, other: 1 }),
    );
    expect(readUserServerDefinitions(file)).toEqual({ figma: { command: 'npx' } });
    expect(readUserServerDefinitions(join(folder, 'missing.json'))).toEqual({});
    writeFileSync(file, '{not json');
    expect(readUserServerDefinitions(file)).toEqual({});
    writeFileSync(file, JSON.stringify({ mcpServers: [] }));
    expect(readUserServerDefinitions(file)).toEqual({});
  });
});
