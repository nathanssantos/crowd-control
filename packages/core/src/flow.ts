import type {
  Flow,
  FlowNode,
  FlowNodeState,
  LoopItem,
  LoopLedger,
  LoopSummary,
} from '@crowd-control/protocol';

const LOOP_DONE = 'done';
const LOOP_IN_PROGRESS = 'in progress';
const LOOP_DROPPED = 'dropped';
const LOOP_BLOCKED = 'blocked';

export function loopFlow(ledger: LoopLedger): Flow {
  const ready = new Set(ledger.ready);
  const known = new Set(ledger.items.map((item) => item.number));
  return {
    id: `loop:${ledger.scope}`,
    title: ledger.title,
    nodes: ledger.items.map((item) =>
      loopNode(item, { ready, stuckReasons: ledger.stuck[item.number] ?? [] }),
    ),
    edges: ledger.items.flatMap((item) =>
      item.deps
        .filter((dep) => known.has(dep))
        .map((dep) => ({
          from: loopNodeId(dep),
          to: loopNodeId(item.number),
          kind: 'needs' as const,
        })),
    ),
  };
}

function loopNodeId(number: string): string {
  return `item:${number}`;
}

function loopNode(
  item: LoopItem,
  { ready, stuckReasons }: { ready: Set<string>; stuckReasons: string[] },
): FlowNode {
  const blockedDetail = item.state.startsWith(LOOP_BLOCKED)
    ? item.state.slice(LOOP_BLOCKED.length).replace(/^[\s:—–-]+/, '')
    : stuckReasons.join('; ');
  return {
    id: loopNodeId(item.number),
    label: item.title,
    kind: 'item',
    state: loopItemState(item, { ready, stuck: stuckReasons.length > 0 }),
    certainty: 'confirmed',
    parentId: null,
    lane: item.lane || null,
    detail: blockedDetail || null,
    startedAt: null,
    endedAt: null,
    refs: { itemNumber: item.number },
  };
}

function loopItemState(
  item: LoopItem,
  { ready, stuck }: { ready: Set<string>; stuck: boolean },
): FlowNodeState {
  if (item.state === LOOP_DONE) return 'done';
  if (item.state === LOOP_IN_PROGRESS) return 'running';
  if (item.state === LOOP_DROPPED) return 'skipped';
  if (item.state.startsWith(LOOP_BLOCKED) || stuck) return 'blocked';
  return ready.has(item.number) ? 'ready' : 'pending';
}

export type LoopStatusKind =
  'running' | 'stalled' | 'waiting' | 'paused' | 'done' | 'planned' | 'none' | 'other';

export interface LoopStatus {
  kind: LoopStatusKind;
  since: string | null;
  text: string | null;
}

export type LoopStatusSource = Pick<LoopSummary, 'status' | 'lastTick'> &
  Partial<Pick<LoopSummary, 'updatedAt' | 'liveTickSeconds'>>;

export const LOOP_WAITS_WITHIN_MS = 1000 * 60 * 60 * 24 * 14; // 14 days
const DEFAULT_LIVE_TICK_SECONDS = 60 * 6; // 6 min

const LOOP_STATUS_WORDS: Readonly<Record<string, 'running' | 'paused' | 'done' | 'planned'>> = {
  RUNNING: 'running',
  RODANDO: 'running',
  PAUSED: 'paused',
  PAUSADO: 'paused',
  DONE: 'done',
  CONCLUIDO: 'done',
  CONCLUÍDO: 'done',
  PLANNED: 'planned',
  PLANEJADO: 'planned',
};

export function loopStatus(loop: LoopStatusSource, now: Date): LoopStatus {
  const text = loop.status?.trim() ?? '';
  if (text.length === 0) return { kind: 'none', since: null, text: null };
  const word = /^[^\s(:—–-]+/.exec(text)?.[0].toUpperCase() ?? '';
  const known = LOOP_STATUS_WORDS[word];
  if (known === 'running') return runningStatus(loop, { now, text });
  if (known === 'paused') return pausedStatus(loop, { now, text });
  if (known) return { kind: known, since: null, text };
  return { kind: 'other', since: null, text: sentenceCase(text) };
}

interface StatusReading {
  now: Date;
  text: string;
}

function msSince(moment: string | null, now: Date): number {
  return moment === null ? Number.POSITIVE_INFINITY : now.getTime() - Date.parse(moment);
}

function lastMovedAt(loop: LoopStatusSource): string | null {
  return loop.lastTick ?? loop.updatedAt ?? null;
}

function runningStatus(loop: LoopStatusSource, { now, text }: StatusReading): LoopStatus {
  const lastMoved = lastMovedAt(loop);
  const liveMs = (loop.liveTickSeconds ?? DEFAULT_LIVE_TICK_SECONDS) * 1000;
  return msSince(lastMoved, now) < liveMs
    ? { kind: 'running', since: null, text }
    : { kind: 'stalled', since: lastMoved, text };
}

function pausedStatus(loop: LoopStatusSource, { now, text }: StatusReading): LoopStatus {
  const touched = loop.updatedAt ?? lastMovedAt(loop);
  return msSince(touched, now) < LOOP_WAITS_WITHIN_MS
    ? { kind: 'waiting', since: touched, text }
    : { kind: 'paused', since: touched, text };
}

function sentenceCase(text: string): string {
  const lower = text.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

const LOOP_STATUS_ORDER: readonly LoopStatusKind[] = [
  'waiting',
  'running',
  'stalled',
  'planned',
  'paused',
  'other',
  'none',
  'done',
];

export function loopsInOrder<T extends LoopStatusSource & { updatedAt: string }>(
  loops: T[],
  now: Date,
): T[] {
  const rank = (loop: T) => LOOP_STATUS_ORDER.indexOf(loopStatus(loop, now).kind);
  return [...loops].sort((a, b) => rank(a) - rank(b) || b.updatedAt.localeCompare(a.updatedAt));
}

export function loopWaitsForPerson(loop: LoopStatusSource, now: Date = new Date()): boolean {
  return loopStatus(loop, now).kind === 'waiting';
}

export function openLoopQuestions(ledger: Pick<LoopLedger, 'questions'>): LoopLedger['questions'] {
  const open = ledger.questions.filter((question) => question.answeredAt === null);
  const asked = open.filter((question) => question.pauseNote !== true);
  return asked.length > 0 ? asked : open;
}

export function loopName(loop: Pick<LoopLedger, 'scope' | 'title'>): string {
  const separators = [' — ', ' – ', ' - ', ': '];
  const prefix = separators
    .map((separator) => loop.scope + separator)
    .find((candidate) => loop.title.startsWith(candidate));
  return prefix ? loop.title.slice(prefix.length) : loop.title;
}

export type FlowSummary = Record<FlowNodeState, number> & { total: number };

export function flowSummary(flow: Flow, parentId: string | null = null): FlowSummary {
  const summary: FlowSummary = {
    total: 0,
    pending: 0,
    ready: 0,
    running: 0,
    waiting: 0,
    queued: 0,
    done: 0,
    failed: 0,
    blocked: 0,
    skipped: 0,
  };
  for (const node of flow.nodes) {
    if (node.parentId !== parentId) continue;
    summary.total += 1;
    summary[node.state] += 1;
  }
  return summary;
}

export function flowLanes(flow: Flow, parentId: string | null = null): (string | null)[] {
  const lanes: (string | null)[] = [];
  for (const node of flow.nodes) {
    if (node.parentId === parentId && !lanes.includes(node.lane)) lanes.push(node.lane);
  }
  return lanes;
}
