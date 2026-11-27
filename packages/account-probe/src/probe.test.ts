import type { AccountInfo, SDKControlGetUsageResponse } from '@anthropic-ai/claude-agent-sdk';
import { describe, expect, it } from 'vitest';
import {
  accountOf,
  CLIENT_APP,
  createClaudeCodeProbe,
  probeEnvironment,
  type StartQuery,
  usageWindowsOf,
} from './probe.ts';

const RESETS_AT = '2026-11-27T17:00:00.000Z';

function usageAnswer(limits: Record<string, unknown>): SDKControlGetUsageResponse {
  return {
    subscription_type: 'max',
    rate_limits_available: true,
    rate_limits: limits,
  } as unknown as SDKControlGetUsageResponse;
}

interface FakeQuery {
  startQuery: StartQuery;
  started: { env: Record<string, string | undefined>; settingSources: unknown }[];
  closed: () => number;
  promptEnded: Promise<number>;
}

async function messagesUntilEnd(prompt: unknown): Promise<number> {
  let count = 0;
  for await (const message of prompt as AsyncIterable<unknown>) {
    if (message !== undefined) count += 1;
  }
  return count;
}

function fakeQuery(answers: {
  accountInfo: () => Promise<AccountInfo>;
  usage?: () => Promise<SDKControlGetUsageResponse>;
}): FakeQuery {
  const started: FakeQuery['started'] = [];
  let closed = 0;
  let promptEnded: Promise<number> = Promise.resolve(-1);
  const startQuery = ((request: Parameters<StartQuery>[0]) => {
    promptEnded = messagesUntilEnd(request.prompt);
    started.push({
      env: request.options?.env ?? {},
      settingSources: request.options?.settingSources,
    });
    return {
      accountInfo: answers.accountInfo,
      usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: () =>
        answers.usage?.() ?? Promise.reject(new Error('no usage')),
      close: () => {
        closed += 1;
      },
    };
  }) as unknown as StartQuery;
  return {
    startQuery,
    started,
    closed: () => closed,
    get promptEnded() {
      return promptEnded;
    },
  };
}

describe('who is signed in to a folder of an account', () => {
  it('reads the plan, the organization, the e-mail and where the login comes from', () => {
    expect(
      accountOf({
        email: 'person@company.test',
        organization: 'Company',
        subscriptionType: 'team',
        tokenSource: 'claude.ai',
        apiKeySource: 'none',
      }),
    ).toEqual({
      organization: 'Company',
      plan: 'team',
      email: 'person@company.test',
      authentication: 'claude.ai',
    });
  });

  it('a folder nobody signed in to has no account', () => {
    expect(accountOf({ apiKeySource: 'none', tokenSource: 'none' })).toBeNull();
  });
});

describe('the usage of the plan', () => {
  it('turns the percentages into fractions and keeps the windows of the plan and of each model', () => {
    expect(
      usageWindowsOf(
        usageAnswer({
          five_hour: { utilization: 42, resets_at: RESETS_AT },
          seven_day: { utilization: 18, resets_at: null },
          model_scoped: [{ display_name: 'Opus', utilization: 64, resets_at: RESETS_AT }],
        }),
      ),
    ).toEqual([
      { limitType: 'five_hour', label: null, utilization: 0.42, resetsAt: RESETS_AT },
      { limitType: 'seven_day', label: null, utilization: 0.18, resetsAt: null },
      { limitType: 'model:Opus', label: 'Opus', utilization: 0.64, resetsAt: RESETS_AT },
    ]);
  });

  it('a window without a percentage is left out, and a reset that is not a date is unknown', () => {
    expect(
      usageWindowsOf(
        usageAnswer({
          five_hour: { utilization: null, resets_at: RESETS_AT },
          seven_day: { utilization: 5, resets_at: 'soon' },
        }),
      ),
    ).toEqual([{ limitType: 'seven_day', label: null, utilization: 0.05, resetsAt: null }]);
  });

  it('an account without plan limits has no windows to show', () => {
    expect(usageWindowsOf({ ...usageAnswer({}), rate_limits_available: false })).toBeNull();
  });
});

describe('the environment of the probe', () => {
  it('drops what ties the process to a parent session, and points at the folder of the account', () => {
    const environment = probeEnvironment(
      { PATH: '/usr/bin', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'parent' },
      '/accounts/personal',
    );
    expect(environment).toEqual({
      PATH: '/usr/bin',
      CLAUDE_AGENT_SDK_CLIENT_APP: CLIENT_APP,
      CROWD_CONTROL_MANAGED: '1',
      CLAUDE_CONFIG_DIR: '/accounts/personal',
    });
  });

  it('the login of the machine keeps the folder the service was started with', () => {
    expect(probeEnvironment({ CLAUDE_CONFIG_DIR: '/from/parent' }, null)).toMatchObject({
      CLAUDE_CONFIG_DIR: '/from/parent',
    });
  });
});

describe('asking Claude Code about an account', () => {
  it('answers who is signed in and the usage, reads no settings and closes the probe', async () => {
    const fake = fakeQuery({
      accountInfo: () => Promise.resolve({ email: 'person@home.test', subscriptionType: 'max' }),
      usage: () =>
        Promise.resolve(usageAnswer({ five_hour: { utilization: 7, resets_at: RESETS_AT } })),
    });
    const probe = createClaudeCodeProbe({ startQuery: fake.startQuery, parentEnvironment: {} });
    expect(await probe.inspect('/accounts/home')).toEqual({
      account: { organization: null, plan: 'max', email: 'person@home.test', authentication: null },
      windows: [{ limitType: 'five_hour', label: null, utilization: 0.07, resetsAt: RESETS_AT }],
    });
    expect(fake.started).toHaveLength(1);
    expect(fake.started[0]?.settingSources).toEqual([]);
    expect(fake.started[0]?.env.CLAUDE_CONFIG_DIR).toBe('/accounts/home');
    expect(fake.closed()).toBe(1);
    expect(await fake.promptEnded).toBe(0);
  });

  it('a folder nobody signed in to is not asked for its usage', async () => {
    let usageAsked = false;
    const fake = fakeQuery({
      accountInfo: () => Promise.resolve({}),
      usage: () => {
        usageAsked = true;
        return Promise.resolve(usageAnswer({}));
      },
    });
    const probe = createClaudeCodeProbe({ startQuery: fake.startQuery, parentEnvironment: {} });
    expect(await probe.inspect('/accounts/new')).toEqual({ account: null, windows: null });
    expect(usageAsked).toBe(false);
  });

  it('a usage that fails still answers who is signed in', async () => {
    const fake = fakeQuery({
      accountInfo: () => Promise.resolve({ email: 'person@home.test' }),
      usage: () => Promise.reject(new Error('experimental call went away')),
    });
    const probe = createClaudeCodeProbe({ startQuery: fake.startQuery, parentEnvironment: {} });
    expect(await probe.inspect(null)).toMatchObject({
      account: { email: 'person@home.test' },
      windows: null,
    });
  });

  it('a Claude Code that does not answer in time counts as nobody signed in, and is closed', async () => {
    const fake = fakeQuery({ accountInfo: () => new Promise<AccountInfo>(() => undefined) });
    const probe = createClaudeCodeProbe({
      startQuery: fake.startQuery,
      timeoutMs: 5,
      parentEnvironment: {},
    });
    expect(await probe.inspect(null)).toEqual({ account: null, windows: null });
    expect(fake.closed()).toBe(1);
  });

  it('a Claude Code that cannot start counts as nobody signed in', async () => {
    const failing = (() => {
      throw new Error('claude is not installed');
    }) as unknown as StartQuery;
    const probe = createClaudeCodeProbe({ startQuery: failing, parentEnvironment: {} });
    expect(await probe.inspect(null)).toEqual({ account: null, windows: null });
  });
});
