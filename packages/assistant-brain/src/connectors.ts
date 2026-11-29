import type {
  McpClaudeAIProxyServerConfig,
  McpServerStatus,
  Query,
  SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { query } from '@anthropic-ai/claude-agent-sdk';
import { probeEnvironment } from '@crowd-control/account-probe';
import type { StartQuery } from './start-query.ts';
import { InputQueue } from './input-queue.ts';

const CLAUDE_AI_SCOPE = 'claudeai';
const CONNECTED = 'connected';
const STATUS_WAIT_MS = 1000 * 20; // 20 s
const STATUS_POLL_MS = 500;

export interface ListMcpServersOptions {
  startQuery?: StartQuery;
  configDirectory: string | null;
  dataDirectory: string;
  parentEnvironment?: NodeJS.ProcessEnv;
  waitMs?: number;
  pollMs?: number;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

interface StatusPolling {
  waitMs?: number;
  pollMs?: number;
}

export async function settledMcpServers(
  running: Pick<Query, 'mcpServerStatus'>,
  { waitMs = STATUS_WAIT_MS, pollMs = STATUS_POLL_MS }: StatusPolling = {},
): Promise<McpServerStatus[]> {
  const started = Date.now();
  let servers = await running.mcpServerStatus();
  while (servers.some((server) => server.status === 'pending') && Date.now() - started < waitMs) {
    await wait(pollMs);
    servers = await running.mcpServerStatus();
  }
  return servers;
}

export async function listAccountMcpServers(
  options: ListMcpServersOptions,
): Promise<McpServerStatus[]> {
  const startQuery = options.startQuery ?? query;
  const prompt = new InputQueue<SDKUserMessage>();
  const running = startQuery({
    prompt,
    options: {
      cwd: options.dataDirectory,
      env: probeEnvironment(options.parentEnvironment ?? process.env, options.configDirectory),
      settingSources: ['user'],
      settings: { disableAllHooks: true },
      strictMcpConfig: false,
      persistSession: false,
    },
  });
  try {
    return await settledMcpServers(running, options);
  } finally {
    prompt.end();
    running.close();
  }
}

export function allowedConnectors(
  servers: readonly McpServerStatus[],
  allowed: ReadonlySet<string>,
): Record<string, McpClaudeAIProxyServerConfig> {
  const connectors: Record<string, McpClaudeAIProxyServerConfig> = {};
  for (const server of servers) {
    const { config } = server;
    if (
      server.scope === CLAUDE_AI_SCOPE &&
      server.status === CONNECTED &&
      allowed.has(server.name) &&
      config?.type === 'claudeai-proxy'
    ) {
      connectors[server.name] = config;
    }
  }
  return connectors;
}

const USER_SCOPE = 'user';
const PASSED_THROUGH: ReadonlySet<string> = new Set(['stdio', 'sse', 'http']);

export type UserServerConfig = Exclude<
  NonNullable<McpServerStatus['config']>,
  McpClaudeAIProxyServerConfig | { type: 'sdk' }
>;

export function connectedUserServers(servers: readonly McpServerStatus[]): string[] {
  return servers
    .filter((server) => server.scope === USER_SCOPE && server.status === CONNECTED)
    .map((server) => server.name);
}

const ACCOUNT_CONFIG_FILE = '.claude.json';

export type UserServerDefinitions = Readonly<Record<string, UserServerConfig>>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function accountConfigFile(configDirectory: string | null, homeDirectory = homedir()) {
  return join(configDirectory ?? homeDirectory, ACCOUNT_CONFIG_FILE);
}

export function readUserServerDefinitions(file: string): UserServerDefinitions {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
    const servers = isRecord(parsed) ? parsed.mcpServers : undefined;
    if (!isRecord(servers)) return {};
    return Object.fromEntries(
      Object.entries(servers).filter(([, definition]) => isRecord(definition)),
    ) as UserServerDefinitions;
  } catch {
    return {};
  }
}

function typeOf(config: { type?: string }): string {
  return config.type ?? 'stdio';
}

function sameServer(status: UserServerConfig, stored: UserServerConfig): boolean {
  if (typeOf(status) !== typeOf(stored)) return false;
  if ('command' in status && 'command' in stored) return status.command === stored.command;
  if ('url' in status && 'url' in stored) return status.url === stored.url;
  return false;
}

interface UserServerChoice {
  allowed: ReadonlySet<string>;
  definitions?: UserServerDefinitions;
}

export function allowedUserServers(
  servers: readonly McpServerStatus[],
  { allowed, definitions = {} }: UserServerChoice,
): Record<string, UserServerConfig> {
  const chosen: Record<string, UserServerConfig> = {};
  for (const server of servers) {
    const { config } = server;
    const type = config === undefined ? 'none' : (config.type ?? 'stdio');
    if (
      server.scope === USER_SCOPE &&
      server.status === CONNECTED &&
      allowed.has(server.name) &&
      config !== undefined &&
      PASSED_THROUGH.has(type)
    ) {
      const fromStatus = config as UserServerConfig;
      const stored = definitions[server.name];
      chosen[server.name] =
        stored !== undefined && sameServer(fromStatus, stored) ? stored : fromStatus;
    }
  }
  return chosen;
}
