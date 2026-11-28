import type {
  McpClaudeAIProxyServerConfig,
  McpServerStatus,
  Query,
  SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk';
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

export async function settledMcpServers(
  running: Pick<Query, 'mcpServerStatus'>,
  waitMs: number = STATUS_WAIT_MS,
  pollMs: number = STATUS_POLL_MS,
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
      strictMcpConfig: false,
      persistSession: false,
    },
  });
  try {
    return await settledMcpServers(running, options.waitMs, options.pollMs);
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

export function allowedUserServers(
  servers: readonly McpServerStatus[],
  allowed: ReadonlySet<string>,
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
      chosen[server.name] = config as UserServerConfig;
    }
  }
  return chosen;
}
