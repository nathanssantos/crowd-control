import { loopFlow, loopName } from '@crowd-control/core';
import type { FlowNodeState, LoopLedger, LoopLimits } from '@crowd-control/protocol';
import { messages } from '../../messages.ts';

export function limitsSentence(limits: LoopLimits): string {
  const parts = [
    limits.devTotal === null ? null : messages.loops.limitDevelopers(limits.devTotal),
    limits.devPerLane === null ? null : messages.loops.limitPerLane(limits.devPerLane),
    limits.reviewers === null ? null : messages.loops.limitReviewers(limits.reviewers),
  ].filter((part) => part !== null);
  return parts.length === 0 ? messages.loops.noLimits : parts.join(', ');
}

export const STATES_CLOSED: readonly FlowNodeState[] = ['done', 'skipped'];

export function openItemsOf(ledger: LoopLedger): number {
  return loopFlow(ledger).nodes.filter((node) => !STATES_CLOSED.includes(node.state)).length;
}

export function nameBesideTheKey(loop: Pick<LoopLedger, 'scope' | 'title'>): string | null {
  const name = loopName(loop);
  return name === loop.scope ? null : name;
}

export const LOOPS_REFRESH_MS = 1000 * 5; // 5 s

export function loopsPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/loops`;
}

export function loopPath(projectId: string, scope: string): string {
  return `${loopsPath(projectId)}/${encodeURIComponent(scope)}`;
}

export function loopQueryKey(projectId: string, scope: string): string[] {
  return ['loop', projectId, scope];
}

export function loopsQueryKey(projectId: string): string[] {
  return ['loops', projectId];
}
