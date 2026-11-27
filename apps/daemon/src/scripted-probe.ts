import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { AccountProbe, ProbedAccount, UsageWindow } from '@crowd-control/account-probe';

export const SCRIPTED_LOGIN_FILE = 'scripted-login';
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

export function createScriptedProbe(now: () => Date = () => new Date()): AccountProbe {
  return {
    inspect(configDirectory) {
      const account = scriptedAccount(configDirectory);
      return Promise.resolve({
        account,
        windows: account ? scriptedWindows(configDirectory, now()) : null,
      });
    },
  };
}
