import type { UsageLimit, WorkspaceState } from '@crowd-control/core';
import { SIGNED_IN, workspaceWith } from './workspaces.ts';

const RESET = '2026-11-27T16:00:00.000Z';

export function limit(
  limitType: string,
  utilization: number | null,
  extra: Partial<UsageLimit> = {},
): UsageLimit {
  return {
    limitType,
    status: 'allowed',
    utilization,
    resetsAt: RESET,
    usingOverage: false,
    observedAt: '2026-11-27T14:59:00.000Z',
    label: null,
    ...extra,
  };
}

export function withAccounts(): WorkspaceState {
  const workspace = workspaceWith({});
  return {
    ...workspace,
    accounts: {
      default: {
        id: 'default',
        label: '',
        configDirectory: null,
        enabled: true,
        allowedProjectIds: null,
        identity: SIGNED_IN,
      },
      work: {
        id: 'work',
        label: 'Trabalho',
        configDirectory: '/accounts/work',
        enabled: true,
        allowedProjectIds: ['p-stock'],
        identity: SIGNED_IN,
      },
      off: {
        id: 'off',
        label: 'Reserva',
        configDirectory: '/accounts/off',
        enabled: false,
        allowedProjectIds: null,
        identity: null,
      },
    },
    accountOrder: ['work', 'default', 'off'],
    limits: {
      default: {
        five_hour: limit('five_hour', 0.42),
        seven_day: limit('seven_day', 0.18),
        'model:Opus': limit('model:Opus', 0.64, { label: 'Opus' }),
      },
      work: { five_hour: limit('five_hour', 0.07) },
    },
  };
}
