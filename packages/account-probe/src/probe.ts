import { tmpdir } from 'node:os';
import {
  type AccountInfo,
  query,
  type SDKControlGetUsageResponse,
  type SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { MANAGED_SESSION_VARIABLE } from '@crowd-control/protocol';

export const CLIENT_APP = 'crowd-control/0.0.0';
const ACCOUNT_PROBE_TIMEOUT_MS = 1000 * 30; // 30 s

const CONFIG_DIRECTORY_VARIABLE = 'CLAUDE_CONFIG_DIR';
const NO_SOURCE = 'none';
const PLAN_WINDOWS = ['five_hour', 'seven_day', 'seven_day_opus', 'seven_day_sonnet'] as const;
const PERCENT = 100;
const NOTHING_FOUND: AccountInspection = { account: null, windows: null };

const PARENT_SESSION_VARIABLES: ReadonlySet<string> = new Set([
  'CLAUDECODE',
  'CLAUDE_CODE_CHILD_NOTES_DIR',
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_EXECPATH',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_CODE_SESSION_ATTENDED',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_EFFORT',
  'CLAUDE_PID',
]);

export interface ProbedAccount {
  organization: string | null;
  plan: string | null;
  email: string | null;
  authentication: string | null;
}

export interface UsageWindow {
  limitType: string;
  label: string | null;
  utilization: number;
  resetsAt: string | null;
}

export interface AccountInspection {
  account: ProbedAccount | null;
  windows: UsageWindow[] | null;
}

export interface AccountProbe {
  inspect(configDirectory: string | null): Promise<AccountInspection>;
}

export type StartQuery = typeof query;

interface OpenPrompt {
  messages: AsyncIterable<SDKUserMessage>;
  end: () => void;
}

function openPrompt(): OpenPrompt {
  let end!: () => void;
  const ended = new Promise<void>((resolve) => {
    end = resolve;
  });
  async function* messages(): AsyncGenerator<SDKUserMessage> {
    await ended;
    yield* [];
  }
  return { messages: messages(), end };
}

export function probeEnvironment(
  parent: NodeJS.ProcessEnv,
  configDirectory: string | null,
): Record<string, string> {
  const environment: Record<string, string> = {};
  for (const [name, value] of Object.entries(parent)) {
    if (value !== undefined && !PARENT_SESSION_VARIABLES.has(name)) environment[name] = value;
  }
  return {
    ...environment,
    CLAUDE_AGENT_SDK_CLIENT_APP: CLIENT_APP,
    [MANAGED_SESSION_VARIABLE]: '1',
    ...(configDirectory ? { [CONFIG_DIRECTORY_VARIABLE]: configDirectory } : {}),
  };
}

export function usageWindowsOf(answer: SDKControlGetUsageResponse): UsageWindow[] | null {
  const limits = answer.rate_limits;
  if (!answer.rate_limits_available || !limits) return null;
  const plan = PLAN_WINDOWS.flatMap((limitType) => {
    const window = limits[limitType];
    return window
      ? usageWindow({
          limitType,
          label: null,
          percentage: window.utilization,
          resetsAt: window.resets_at,
        })
      : [];
  });
  const byModel = (limits.model_scoped ?? []).flatMap((window) =>
    usageWindow({
      limitType: `model:${window.display_name}`,
      label: window.display_name,
      percentage: window.utilization,
      resetsAt: window.resets_at,
    }),
  );
  return [...plan, ...byModel];
}

interface WindowReading {
  limitType: string;
  label: string | null;
  percentage: number | null;
  resetsAt: string | null;
}

function usageWindow({ limitType, label, percentage, resetsAt }: WindowReading): UsageWindow[] {
  if (percentage === null) return [];
  const reset = resetsAt === null ? Number.NaN : Date.parse(resetsAt);
  return [
    {
      limitType,
      label,
      utilization: percentage / PERCENT,
      resetsAt: Number.isNaN(reset) ? null : new Date(reset).toISOString(),
    },
  ];
}

export function accountOf(info: AccountInfo): ProbedAccount | null {
  const authentication =
    [info.apiKeySource, info.tokenSource].find((source) => source && source !== NO_SOURCE) ?? null;
  if (!info.email && !info.organization && !info.subscriptionType && !authentication) return null;
  return {
    organization: info.organization ?? null,
    plan: info.subscriptionType ?? null,
    email: info.email ?? null,
    authentication,
  };
}

export interface ClaudeCodeProbeOptions {
  startQuery?: StartQuery;
  timeoutMs?: number;
  parentEnvironment?: NodeJS.ProcessEnv;
}

export function createClaudeCodeProbe(options: ClaudeCodeProbeOptions = {}): AccountProbe {
  const startQuery = options.startQuery ?? query;
  const timeoutMs = options.timeoutMs ?? ACCOUNT_PROBE_TIMEOUT_MS;
  const parentEnvironment = options.parentEnvironment ?? process.env;
  return {
    async inspect(configDirectory) {
      const prompt = openPrompt();
      let timer: NodeJS.Timeout | undefined;
      const tooLate = new Promise<null>((resolve) => {
        timer = setTimeout(() => {
          resolve(null);
        }, timeoutMs);
      });
      const orNothing = <T>(asked: Promise<T>): Promise<T | null> =>
        Promise.race([asked.catch(() => null), tooLate]);
      let probe: ReturnType<StartQuery> | null = null;
      try {
        probe = startQuery({
          prompt: prompt.messages,
          options: {
            cwd: tmpdir(),
            env: probeEnvironment(parentEnvironment, configDirectory),
            settingSources: [],
            persistSession: false,
          },
        });
        const info = await orNothing(probe.accountInfo());
        const account = info ? accountOf(info) : null;
        if (!account) return NOTHING_FOUND;
        const usage = await orNothing(
          probe.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }),
        );
        return { account, windows: usage ? usageWindowsOf(usage) : null };
      } catch {
        return NOTHING_FOUND;
      } finally {
        clearTimeout(timer);
        prompt.end();
        probe?.close();
      }
    },
  };
}
