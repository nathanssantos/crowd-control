import type { HeavyWork, TerminalSession } from '@crowd-control/protocol';

export type HeavyWorkState = 'waiting' | 'running';

export interface HeavyWorkView extends HeavyWork {
  state: HeavyWorkState;
  since: string;
}

export type CostsByHour = Record<string, number>;

const HOUR_LENGTH = 'YYYY-MM-DDTHH'.length;
const DAYS_OF_COST_KEPT = 15;
const MS_PER_DAY = 1000 * 60 * 60 * 24; // 1 day

function hourOf(at: string): string {
  return new Date(at).toISOString().slice(0, HOUR_LENGTH);
}

export function instantOfHour(hour: string): number {
  return Date.parse(`${hour}:00:00.000Z`);
}

export function withCost(
  costs: Record<string, CostsByHour>,
  projectId: string,
  at: string,
  costUsd: number,
): Record<string, CostsByHour> {
  if (costUsd <= 0) return costs;
  const hour = hourOf(at);
  const ofTheProject = costs[projectId] ?? {};
  const known = ofTheProject[hour];
  if (known !== undefined) {
    return { ...costs, [projectId]: { ...ofTheProject, [hour]: known + costUsd } };
  }
  const oldest = instantOfHour(hour) - DAYS_OF_COST_KEPT * MS_PER_DAY;
  const kept = Object.entries(ofTheProject).filter(
    ([recorded]) => instantOfHour(recorded) >= oldest,
  );
  return { ...costs, [projectId]: Object.fromEntries([...kept, [hour, costUsd]]) };
}

export function withHeavyWork(
  known: Record<string, HeavyWorkView>,
  work: HeavyWork,
  state: HeavyWorkState,
  at: string,
): Record<string, HeavyWorkView> {
  return { ...known, [work.toolUseId]: { ...work, state, since: at } };
}

export function withoutKey<T>(records: Record<string, T>, key: string): Record<string, T> {
  const { [key]: _removed, ...rest } = records;
  return rest;
}

export function terminalsWithout(
  terminals: Record<string, TerminalSession>,
  projectId: string,
): Record<string, TerminalSession> {
  return Object.fromEntries(
    Object.entries(terminals).filter(([, terminal]) => terminal.projectId !== projectId),
  );
}
