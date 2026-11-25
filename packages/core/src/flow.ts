import type {
  AgentStatus,
  AttentionItem,
  Flow,
  FlowEdge,
  FlowNode,
  FlowNodeState,
  LoopItem,
  LoopLedger,
  LoopSummary,
} from '@crowd-control/protocol';
import { type AgentTask, readyTaskIds } from './tasks.ts';
import {
  type AgentNode,
  agentsInOrder,
  type BackgroundWork,
  type TranscriptItem,
  type TranscriptState,
} from './transcript.ts';

export const SESSION_LANES = {
  skills: 'skills',
  steps: 'steps',
  agents: 'agents',
  background: 'background',
} as const;

const SKILL_TOOL = 'Skill';
const SLASH_COMMAND = /^\/([\w:-]+)/;
const TOP_LEVEL = '';

const STATE_OF_AGENT: Record<AgentStatus, FlowNodeState> = {
  running: 'running',
  completed: 'done',
  failed: 'failed',
  stopped: 'skipped',
};

const LOOP_DONE = 'done';
const LOOP_IN_PROGRESS = 'in progress';
const LOOP_DROPPED = 'dropped';
const LOOP_BLOCKED = 'blocked';

export function sessionFlow(transcript: TranscriptState, attention: AttentionItem[]): Flow {
  const waiting = attention.filter((item) => item.sessionId === transcript.sessionId);
  const agents = agentsInOrder(transcript);
  const agentsStillWork = agents.some((agent) => agent.status === 'running');
  const skills = skillNodes(transcript.items, agentsStillWork);
  const mainWaits = waiting.some((item) => item.agentId === null);
  const tasks = taskNodes(transcript.tasks, mainWaits);
  const skillOfAgent = new Map(
    agents.map((agent) => [agent.id, skillActiveAt(skills, agent.startedAt)]),
  );
  const waitingAgents = new Set(waiting.flatMap((item) => (item.agentId ? [item.agentId] : [])));
  const taskIsRunning = tasks.some((node) => node.state === 'waiting');
  const skillsShown = mainWaits && !taskIsRunning ? withLastRunningWaiting(skills) : skills;

  return {
    id: `session:${transcript.sessionId}`,
    title: '',
    nodes: [
      ...skillsShown,
      ...tasks,
      ...agents.map((agent) => agentNode(agent, waitingAgents)),
      ...Object.values(transcript.background).map(backgroundNode),
    ],
    edges: [
      ...chain(skills.map((node) => node.id)),
      ...taskEdges(transcript.tasks),
      ...agentEdges(agents, skillOfAgent),
    ],
  };
}

function skillNodes(items: TranscriptItem[], agentsStillWork: boolean): FlowNode[] {
  const lastTurnAt = agentsStillWork
    ? null
    : (items.findLast((item) => item.kind === 'turn')?.at ?? null);
  const starts = items.flatMap((item) => {
    const label = skillLabel(item);
    return label ? [{ item, label }] : [];
  });
  return starts.map(({ item, label }, index) => {
    const next = starts[index + 1]?.item.at ?? null;
    const closedByTurn = lastTurnAt !== null && lastTurnAt >= item.at ? lastTurnAt : null;
    const endedAt = next ?? closedByTurn;
    const failed = item.kind === 'tool' && item.status === 'failed';
    return {
      id: `skill:${item.id}`,
      label,
      kind: 'skill',
      state: failed ? 'failed' : endedAt ? 'done' : 'running',
      certainty: failed ? 'confirmed' : 'assumed',
      parentId: null,
      lane: SESSION_LANES.skills,
      detail: null,
      startedAt: item.at,
      endedAt,
      refs: item.kind === 'tool' ? { toolUseId: item.id } : { messageId: item.id },
    };
  });
}

function skillLabel(item: TranscriptItem): string | null {
  if (item.kind === 'tool' && item.name === SKILL_TOOL && item.agentToolUseId === null) {
    return typeof item.input.skill === 'string' ? `/${item.input.skill}` : '/skill';
  }
  if (item.kind === 'user') {
    const command = SLASH_COMMAND.exec(item.text.trim());
    return command ? `/${command[1] ?? ''}` : null;
  }
  return null;
}

function withLastRunningWaiting(skills: FlowNode[]): FlowNode[] {
  const last = skills.findLast((node) => node.state === 'running');
  return skills.map((node) => (node === last ? { ...node, state: 'waiting' } : node));
}

function skillActiveAt(skills: FlowNode[], at: string): string | null {
  const active = skills.findLast((node) => node.startedAt !== null && node.startedAt <= at);
  return active?.id ?? null;
}

function taskNodes(tasks: AgentTask[], mainWaits: boolean): FlowNode[] {
  const ready = new Set(readyTaskIds(tasks));
  return tasks.map((task) => ({
    id: taskNodeId(task.id),
    label: task.subject,
    kind: 'step',
    state: taskState(task, ready, mainWaits),
    certainty: 'confirmed',
    parentId: null,
    lane: SESSION_LANES.steps,
    detail: task.status === 'in_progress' ? task.activeForm : null,
    startedAt: null,
    endedAt: null,
    refs: { taskId: task.id },
  }));
}

function taskState(task: AgentTask, ready: Set<string>, mainWaits: boolean): FlowNodeState {
  if (task.status === 'completed') return 'done';
  if (task.status === 'in_progress') return mainWaits ? 'waiting' : 'running';
  return ready.has(task.id) ? 'ready' : 'pending';
}

function taskEdges(tasks: AgentTask[]): FlowEdge[] {
  const known = new Set(tasks.map((task) => task.id));
  return tasks.flatMap((task) =>
    task.blockedBy
      .filter((id) => known.has(id))
      .map((id) => ({ from: taskNodeId(id), to: taskNodeId(task.id), kind: 'needs' as const })),
  );
}

function taskNodeId(taskId: string): string {
  return `task:${taskId}`;
}

function agentNodeId(agentId: string): string {
  return `agent:${agentId}`;
}

function agentNode(agent: AgentNode, waitingAgents: Set<string>): FlowNode {
  return {
    id: agentNodeId(agent.id),
    label: agent.name ?? (agent.description || agent.agentType || ''),
    kind: 'agent',
    state: waitingAgents.has(agent.id) ? 'waiting' : STATE_OF_AGENT[agent.status],
    certainty: 'confirmed',
    parentId: agent.parentAgentId ? agentNodeId(agent.parentAgentId) : null,
    lane: SESSION_LANES.agents,
    detail: agent.name ? agent.description || null : null,
    startedAt: agent.startedAt,
    endedAt: agent.finishedAt,
    refs: { agentId: agent.id, ...(agent.toolUseId ? { toolUseId: agent.toolUseId } : {}) },
  };
}

function backgroundNode(work: BackgroundWork): FlowNode {
  return {
    id: `background:${work.id}`,
    label: work.description,
    kind: 'check',
    state: STATE_OF_AGENT[work.status],
    certainty: 'confirmed',
    parentId: null,
    lane: SESSION_LANES.background,
    detail: work.summary || null,
    startedAt: work.startedAt,
    endedAt: work.finishedAt,
    refs: work.toolUseId ? { toolUseId: work.toolUseId } : {},
  };
}

function agentEdges(agents: AgentNode[], skillOfAgent: Map<string, string | null>): FlowEdge[] {
  const groups = new Map<string, AgentNode[]>();
  for (const agent of agents) {
    const key = `${agent.parentAgentId ?? TOP_LEVEL}\u0000${skillOfAgent.get(agent.id) ?? TOP_LEVEL}`;
    groups.set(key, [...(groups.get(key) ?? []), agent]);
  }
  return [...groups.values()].flatMap((siblings) => {
    const waves = wavesOf(siblings);
    const first = waves[0] ?? [];
    const skillId = first[0] && !first[0].parentAgentId ? skillOfAgent.get(first[0].id) : null;
    const fromSkill = skillId
      ? first.map((agent) => ({ from: skillId, to: agentNodeId(agent.id), kind: 'then' as const }))
      : [];
    const betweenWaves = waves.slice(1).flatMap((wave, index) =>
      (waves[index] ?? []).flatMap((earlier) =>
        wave.map((later) => ({
          from: agentNodeId(earlier.id),
          to: agentNodeId(later.id),
          kind: 'then' as const,
        })),
      ),
    );
    return [...fromSkill, ...betweenWaves];
  });
}

export function wavesOf(agents: AgentNode[]): AgentNode[][] {
  const ordered = [...agents].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const waves: AgentNode[][] = [];
  for (const agent of ordered) {
    const current = waves.at(-1);
    const currentIsOver = current?.every(
      (earlier) => earlier.finishedAt !== null && earlier.finishedAt <= agent.startedAt,
    );
    if (!current || currentIsOver) waves.push([agent]);
    else current.push(agent);
  }
  return waves;
}

function chain(ids: string[]): FlowEdge[] {
  return ids.slice(1).map((to, index) => ({ from: ids[index] ?? to, to, kind: 'then' as const }));
}

export function loopFlow(ledger: LoopLedger): Flow {
  const ready = new Set(ledger.ready);
  const known = new Set(ledger.items.map((item) => item.number));
  return {
    id: `loop:${ledger.scope}`,
    title: ledger.title,
    nodes: ledger.items.map((item) => loopNode(item, ready, ledger.stuck[item.number] ?? [])),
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

function loopNode(item: LoopItem, ready: Set<string>, stuckReasons: string[]): FlowNode {
  const blockedDetail = item.state.startsWith(LOOP_BLOCKED)
    ? item.state.slice(LOOP_BLOCKED.length).replace(/^[\s:—–-]+/, '')
    : stuckReasons.join('; ');
  return {
    id: loopNodeId(item.number),
    label: item.title,
    kind: 'item',
    state: loopItemState(item, ready, stuckReasons.length > 0),
    certainty: 'confirmed',
    parentId: null,
    lane: item.lane || null,
    detail: blockedDetail || null,
    startedAt: null,
    endedAt: null,
    refs: { itemNumber: item.number },
  };
}

function loopItemState(item: LoopItem, ready: Set<string>, stuck: boolean): FlowNodeState {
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
  const lastMoved = loop.lastTick ?? loop.updatedAt ?? null;
  const idleMs =
    lastMoved === null ? Number.POSITIVE_INFINITY : now.getTime() - Date.parse(lastMoved);
  if (known === 'running') {
    const liveMs = (loop.liveTickSeconds ?? DEFAULT_LIVE_TICK_SECONDS) * 1000;
    return idleMs < liveMs
      ? { kind: 'running', since: null, text }
      : { kind: 'stalled', since: lastMoved, text };
  }
  if (known === 'paused') {
    const touched = loop.updatedAt ?? lastMoved;
    const quietMs =
      touched === null ? Number.POSITIVE_INFINITY : now.getTime() - Date.parse(touched);
    return quietMs < LOOP_WAITS_WITHIN_MS
      ? { kind: 'waiting', since: touched, text }
      : { kind: 'paused', since: touched, text };
  }
  if (known) return { kind: known, since: null, text };
  return { kind: 'other', since: null, text: sentenceCase(text) };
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
