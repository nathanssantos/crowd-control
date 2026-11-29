import {
  accountForProject,
  accountsInOrder,
  LIMIT_REACHED,
  limitsInEffect,
  SESSION_LIMIT,
  type UsageLimit,
  type WorkspaceState,
} from '@crowd-control/core';
import { sep } from 'node:path';
import type { Account } from '@crowd-control/protocol';
import { type Clock, clockTime } from './view-node.ts';

type UsageState = Pick<WorkspaceState, 'accounts' | 'accountOrder' | 'limits' | 'settings'>;

export function projectsOfFolders(
  projects: WorkspaceState['projects'],
  folders: readonly string[],
): string[] {
  return Object.values(projects)
    .filter((project) =>
      folders.some(
        (folder) => folder === project.path || folder.startsWith(`${project.path}${sep}`),
      ),
    )
    .map((project) => project.id)
    .sort();
}

export function projectOfFolders(
  projects: WorkspaceState['projects'],
  folders: readonly string[],
): string | null {
  const holding = Object.values(projects)
    .filter((project) =>
      folders.some(
        (folder) => folder === project.path || folder.startsWith(`${project.path}${sep}`),
      ),
    )
    .sort((a, b) => b.path.length - a.path.length);
  return holding[0]?.id ?? null;
}

const WEEK_LIMIT = 'seven_day';
const MODEL_LIMIT_PREFIX = 'model:';
const WHOLE = 100;

const USAGE_TEXTS = {
  machineAccount: 'Conta desta máquina',
  sessionWindow: 'Sessão de 5 h',
  sessionShort: '5 h',
  weekWindow: 'Semana',
  weekShort: 'semana',
  otherWindow: 'Limite de uso',
  unread: 'Sem leitura ainda',
  noAccount: 'Nenhuma conta ligada',
  everyAccountAtLimit: 'Todas as contas no limite',
  inUse: 'em uso',
  disabled: 'desligada',
  limitReached: 'no limite',
} as const;

export interface UsageWindowView {
  limitType: string;
  name: string;
  percent: number | null;
  reached: boolean;
  resetsAt: string | null;
}

export interface AccountUsage {
  accountId: string;
  name: string;
  enabled: boolean;
  inUse: boolean;
  hasSessionLimit: boolean;
  windows: UsageWindowView[];
}

export function accountName(account: Pick<Account, 'label'>): string {
  return account.label.trim() === '' ? USAGE_TEXTS.machineAccount : account.label;
}

function windowName(limit: UsageLimit): string {
  if (limit.limitType === SESSION_LIMIT) return USAGE_TEXTS.sessionWindow;
  if (limit.limitType === WEEK_LIMIT) return USAGE_TEXTS.weekWindow;
  if (limit.limitType.startsWith(MODEL_LIMIT_PREFIX)) {
    return `${USAGE_TEXTS.weekWindow} (${limit.label ?? limit.limitType.slice(MODEL_LIMIT_PREFIX.length)})`;
  }
  return limit.label ?? USAGE_TEXTS.otherWindow;
}

function windowView(limit: UsageLimit): UsageWindowView {
  return {
    limitType: limit.limitType,
    name: windowName(limit),
    percent: limit.utilization === null ? null : Math.round(limit.utilization * WHOLE),
    reached: limit.status === LIMIT_REACHED || limit.usingOverage,
    resetsAt: limit.resetsAt,
  };
}

const WINDOW_ORDER = [SESSION_LIMIT, WEEK_LIMIT];

function byWindowOrder(a: UsageWindowView, b: UsageWindowView): number {
  const rank = (view: UsageWindowView) => {
    const index = WINDOW_ORDER.indexOf(view.limitType);
    return index === -1 ? WINDOW_ORDER.length : index;
  };
  return rank(a) - rank(b) || a.name.localeCompare(b.name, 'pt-BR');
}

export interface UsageQuery {
  clock: Clock;
  projectId: string | null;
}

function accountsUsage(workspace: UsageState, query: UsageQuery): AccountUsage[] {
  const { projectId } = query;
  const now = query.clock.now;
  const current = accountForProject(workspace, { projectId, now });
  return accountsInOrder(workspace).map((account) => ({
    accountId: account.id,
    name: accountName(account),
    enabled: account.enabled,
    inUse: current?.id === account.id,
    hasSessionLimit: workspace.limits[account.id]?.[SESSION_LIMIT] !== undefined,
    windows: limitsInEffect(workspace, { accountId: account.id, now })
      .map(windowView)
      .sort(byWindowOrder),
  }));
}

export function levelText(window: UsageWindowView | undefined): string {
  if (!window) return '–';
  if (window.reached) return USAGE_TEXTS.limitReached;
  return window.percent === null ? '?' : `${String(window.percent)}%`;
}

function levelSentence(window: UsageWindowView): string {
  if (window.reached) return USAGE_TEXTS.limitReached;
  return window.percent === null ? 'sem número' : `${String(window.percent)}% usada`;
}

export function windowSentence(window: UsageWindowView, clock: Clock): string {
  const level = levelSentence(window);
  const back = window.resetsAt === null ? '' : `, volta às ${clockTime(window.resetsAt, clock)}`;
  return `${window.name}: ${level}${back}`;
}

function shortLevels(usage: AccountUsage): string {
  if (usage.windows.length === 0) return USAGE_TEXTS.unread;
  const session = usage.windows.find((window) => window.limitType === SESSION_LIMIT);
  const week = usage.windows.find((window) => window.limitType === WEEK_LIMIT);
  const weekLevel = `${USAGE_TEXTS.weekShort} ${levelText(week)}`;
  if (!usage.hasSessionLimit) return weekLevel;
  return `${USAGE_TEXTS.sessionShort} ${levelText(session)} · ${weekLevel}`;
}

export interface UsageBarView {
  text: string;
  tooltip: string;
  accessibleLabel: string;
}

export function usageBarOf(workspace: UsageState | null, query: UsageQuery): UsageBarView | null {
  if (workspace === null) return null;
  const { clock } = query;
  const usage = accountsUsage(workspace, query);
  const current = usage.find((account) => account.inUse);
  if (!current) {
    const sentence = usage.some((account) => account.enabled)
      ? USAGE_TEXTS.everyAccountAtLimit
      : USAGE_TEXTS.noAccount;
    return {
      text: `$(dashboard) ${sentence}`,
      tooltip:
        usage.map((account) => `${account.name}: ${shortLevels(account)}`).join('\n') || sentence,
      accessibleLabel: `Consumo: ${sentence}.`,
    };
  }
  const levels = shortLevels(current);
  const lines = current.windows.map((window) => windowSentence(window, clock));
  return {
    text: `$(dashboard) ${levels}`,
    tooltip: [
      `${current.name} (${USAGE_TEXTS.inUse})`,
      ...(lines.length > 0 ? lines : [USAGE_TEXTS.unread]),
    ].join('\n'),
    accessibleLabel: `Consumo de ${current.name}: ${levels}.`,
  };
}

export interface AccountPickItem {
  accountId: string;
  label: string;
  description: string;
  detail: string;
}

export function accountPickItems(workspace: UsageState, query: UsageQuery): AccountPickItem[] {
  const { clock } = query;
  return accountsUsage(workspace, query).map((usage) => {
    const marks = [
      usage.inUse ? USAGE_TEXTS.inUse : null,
      usage.enabled ? null : USAGE_TEXTS.disabled,
    ].filter((mark) => mark !== null);
    return {
      accountId: usage.accountId,
      label: usage.name,
      description: [shortLevels(usage), ...marks].join(' · '),
      detail:
        usage.windows.length === 0
          ? USAGE_TEXTS.unread
          : usage.windows.map((window) => windowSentence(window, clock)).join(' · '),
    };
  });
}
