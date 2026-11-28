import type { McpServerStatus } from '@anthropic-ai/claude-agent-sdk';
import { describe, expect, it } from 'vitest';
import {
  allowedConnectors,
  allowedUserServers,
  connectedUserServers,
  listAccountMcpServers,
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
      allowedUserServers(
        SERVERS,
        new Set(['playwright', 'figma', 'broken', 'project-one', 'no-config']),
      ),
    ).toEqual({
      playwright: { command: 'npx', args: ['@playwright/mcp'] },
      figma: { type: 'http', url: 'https://figma.local/mcp' },
    });
    expect(allowedUserServers(SERVERS, new Set(['figma']))).toEqual({
      figma: { type: 'http', url: 'https://figma.local/mcp' },
    });
  });
});
