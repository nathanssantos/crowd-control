import type {
  McpClaudeAIProxyServerConfig,
  McpServerStatus,
  SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { query } from '@anthropic-ai/claude-agent-sdk';
import { probeEnvironment } from '@crowd-control/account-probe';
import type { StartQuery } from './brain.ts';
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
  const waitMs = options.waitMs ?? STATUS_WAIT_MS;
  const started = Date.now();
  try {
    let servers = await running.mcpServerStatus();
    while (servers.some((server) => server.status === 'pending') && Date.now() - started < waitMs) {
      await wait(options.pollMs ?? STATUS_POLL_MS);
      servers = await running.mcpServerStatus();
    }
    return servers;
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
