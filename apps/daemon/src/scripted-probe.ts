import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AccountProbe, ProbedAccount, UsageWindow } from '@crowd-control/account-probe';

export const SCRIPTED_LOGIN_FILE = 'scripted-login';
export const SCRIPTED_USAGE_FILE = 'scripted-usage.json';
const WINDOW_MS = 1000 * 60 * 60; // 1 h

function scriptedAccount(configDirectory: string | null): ProbedAccount | null {
  if (configDirectory === null) {
    return {
      organization: 'Scripted company',
      plan: 'team',
      email: 'person@company.test',
      authentication: null,
    };
  }
  if (!existsSync(join(configDirectory, SCRIPTED_LOGIN_FILE))) return null;
  return { organization: null, plan: 'max', email: 'person@home.test', authentication: null };
}

function usageSetByTheTest(folder: string | null): Record<string, number> {
  if (folder === null) return {};
  const file = join(folder, SCRIPTED_USAGE_FILE);
  if (!existsSync(file)) return {};
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (typeof parsed !== 'object' || parsed === null) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(
        (entry): entry is [string, number] => typeof entry[1] === 'number',
      ),
    );
  } catch {
    return {};
  }
}

function withUsageSetByTheTest(windows: UsageWindow[], folder: string | null): UsageWindow[] {
  const set = usageSetByTheTest(folder);
  return windows.map((window) => ({
    ...window,
    utilization: set[window.limitType] ?? window.utilization,
  }));
}

function scriptedWindows(configDirectory: string | null, now: Date): UsageWindow[] {
  const resetsAt = new Date(now.getTime() + WINDOW_MS).toISOString();
  return [
    {
      limitType: 'five_hour',
      label: null,
      utilization: configDirectory === null ? 0.42 : 0.07,
      resetsAt,
    },
    { limitType: 'seven_day', label: null, utilization: 0.18, resetsAt },
    { limitType: 'model:Opus', label: 'Opus', utilization: 0.64, resetsAt },
  ];
}

export function createScriptedProbe(
  now: () => Date = () => new Date(),
  primaryConfigDirectory: string | null = null,
): AccountProbe {
  return {
    inspect(configDirectory) {
      const account = scriptedAccount(configDirectory);
      return Promise.resolve({
        account,
        windows: account
          ? withUsageSetByTheTest(
              scriptedWindows(configDirectory, now()),
              configDirectory ?? primaryConfigDirectory,
            )
          : null,
      });
    },
  };
}
