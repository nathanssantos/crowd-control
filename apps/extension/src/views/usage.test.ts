import type { UsageLimit, WorkspaceState } from '@crowd-control/core';
import { describe, expect, it } from 'vitest';
import { workspaceWith } from '../testing/workspaces.ts';
import {
  accountPickItems,
  levelText,
  projectOfFolders,
  usageBarOf,
  windowSentence,
} from './usage.ts';

const CLOCK = { now: new Date('2026-11-27T15:00:00.000Z'), timeZone: 'UTC' };
const RESET = '2026-11-27T16:00:00.000Z';

function limit(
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

function withAccounts(): WorkspaceState {
  const workspace = workspaceWith({});
  return {
    ...workspace,
    accounts: {
      default: { ...workspace.accounts.default!, label: '' },
      work: {
        id: 'work',
        label: 'Trabalho',
        configDirectory: '/accounts/work',
        enabled: true,
        allowedProjectIds: ['p-stock'],
        identity: null,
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

describe('consumption in the status bar', () => {
  it('shows the account in use for the project of the window, with its 5 h and week levels', () => {
    const bar = usageBarOf(withAccounts(), CLOCK, 'p-shop');
    expect(bar).toEqual({
      text: '$(dashboard) 5 h 42% · semana 18%',
      tooltip:
        'Conta desta máquina (em uso)\nSessão de 5 h: 42% usada, volta às 16:00\nSemana: 18% usada, volta às 16:00\nSemana (Opus): 64% usada, volta às 16:00',
      accessibleLabel: 'Consumo de Conta desta máquina: 5 h 42% · semana 18%.',
    });
  });

  it('follows the account the project allows first', () => {
    expect(usageBarOf(withAccounts(), CLOCK, 'p-stock')?.accessibleLabel).toBe(
      'Consumo de Trabalho: 5 h 7% · semana –.',
    );
  });

  it('says there is no reading yet instead of inventing numbers', () => {
    const workspace = workspaceWith({});
    expect(usageBarOf(workspace, CLOCK, null)).toEqual({
      text: '$(dashboard) Sem leitura ainda',
      tooltip: 'Conta desta máquina (em uso)\nSem leitura ainda',
      accessibleLabel: 'Consumo de Conta desta máquina: Sem leitura ainda.',
    });
  });

  it('skips a reading whose window already ended', () => {
    const workspace = withAccounts();
    workspace.limits.default = {
      five_hour: limit('five_hour', 0.9, { resetsAt: '2026-11-27T14:00:00.000Z' }),
    };
    expect(usageBarOf(workspace, CLOCK, 'p-shop')?.text).toBe('$(dashboard) Sem leitura ainda');
  });

  it('says when every account is at its limit, or when none is on', () => {
    const atLimit = withAccounts();
    atLimit.limits = {
      default: { five_hour: limit('five_hour', 1, { status: 'rejected' }) },
      work: { seven_day: limit('seven_day', 0.5, { usingOverage: true }) },
    };
    expect(usageBarOf(atLimit, CLOCK, 'p-stock')).toEqual({
      text: '$(dashboard) Todas as contas no limite',
      tooltip:
        'Trabalho: 5 h – · semana no limite\nConta desta máquina: 5 h no limite · semana –\nReserva: Sem leitura ainda',
      accessibleLabel: 'Consumo: Todas as contas no limite.',
    });
    const noneOn = workspaceWith({});
    noneOn.accounts = { default: { ...noneOn.accounts.default!, enabled: false } };
    expect(usageBarOf(noneOn, CLOCK, null)?.text).toBe('$(dashboard) Nenhuma conta ligada');
    const nothing = { ...noneOn, accountOrder: [] };
    expect(usageBarOf(nothing, CLOCK, null)?.tooltip).toBe('Nenhuma conta ligada');
  });

  it('is absent before the first state arrives', () => {
    expect(usageBarOf(null, CLOCK, null)).toBeNull();
  });
});

describe('the list of accounts', () => {
  it('lists every account in order, with its levels and marks', () => {
    expect(accountPickItems(withAccounts(), CLOCK, 'p-shop')).toEqual([
      {
        accountId: 'work',
        label: 'Trabalho',
        description: '5 h 7% · semana –',
        detail: 'Sessão de 5 h: 7% usada, volta às 16:00',
      },
      {
        accountId: 'default',
        label: 'Conta desta máquina',
        description: '5 h 42% · semana 18% · em uso',
        detail:
          'Sessão de 5 h: 42% usada, volta às 16:00 · Semana: 18% usada, volta às 16:00 · Semana (Opus): 64% usada, volta às 16:00',
      },
      {
        accountId: 'off',
        label: 'Reserva',
        description: 'Sem leitura ainda · desligada',
        detail: 'Sem leitura ainda',
      },
    ]);
  });
});

describe('a usage window in words', () => {
  it('names each kind of window and says when it comes back', () => {
    const view = (each: UsageLimit) =>
      accountPickItems(
        { ...withAccounts(), limits: { default: { [each.limitType]: each } } },
        CLOCK,
        'p-shop',
      )[1]?.detail;
    expect(view(limit('model:Sonnet', 0.3))).toBe('Semana (Sonnet): 30% usada, volta às 16:00');
    expect(view(limit('extra_usage', 0.3, { label: 'Créditos' }))).toBe(
      'Créditos: 30% usada, volta às 16:00',
    );
    expect(view(limit('extra_usage', null, { resetsAt: null }))).toBe('Limite de uso: sem número');
  });

  it('lists the 5 h window, then the week, then the others by name', () => {
    const workspace = withAccounts();
    workspace.limits.default = {
      'model:Sonnet': limit('model:Sonnet', 0.1),
      'model:Opus': limit('model:Opus', 0.2),
      seven_day: limit('seven_day', 0.3),
      five_hour: limit('five_hour', 0.4),
    };
    expect(
      accountPickItems(workspace, CLOCK, 'p-shop')[1]
        ?.detail.split(' · ')
        .map((part) => part.split(':')[0]),
    ).toEqual(['Sessão de 5 h', 'Semana', 'Semana (Opus)', 'Semana (Sonnet)']);
  });

  it('shows a level as a percentage, a question mark or the limit', () => {
    const base = { limitType: 'five_hour', name: 'Sessão de 5 h', resetsAt: null };
    expect(levelText({ ...base, percent: 42, reached: false })).toBe('42%');
    expect(levelText({ ...base, percent: null, reached: false })).toBe('?');
    expect(levelText({ ...base, percent: 100, reached: true })).toBe('no limite');
    expect(levelText(undefined)).toBe('–');
    expect(windowSentence({ ...base, percent: 100, reached: true }, CLOCK)).toBe(
      'Sessão de 5 h: no limite',
    );
  });
});

describe('the project of a window', () => {
  it('is the deepest project that holds one of its folders', () => {
    const { projects } = workspaceWith({});
    expect(projectOfFolders(projects, ['/work/loja/src'])).toBe('p-shop');
    expect(projectOfFolders(projects, ['/work/estoque'])).toBe('p-stock');
    expect(projectOfFolders(projects, ['/tmp', '/work/loja'])).toBe('p-shop');
    expect(projectOfFolders(projects, ['/work/loja-velha'])).toBeNull();
    expect(
      projectOfFolders(
        {
          ...projects,
          inner: { id: 'inner', name: 'Interno', path: '/work/loja/pkg', createdAt: '' },
        },
        ['/work/loja/pkg/src'],
      ),
    ).toBe('inner');
  });
});
