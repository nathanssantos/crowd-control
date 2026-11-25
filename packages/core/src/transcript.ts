import {
  type AgentIdentity,
  type AgentStatus,
  type AgentType,
  type Attachment,
  type EngineNoticeCode,
  type EventEnvelope,
  type EventPayload,
  type FinishedLoop,
  isAgentTaskType,
  type LoadedInstruction,
  type ModelOption,
  type NoticeLevel,
} from '@crowd-control/protocol';
import {
  type Deliverable,
  deliverableFrom,
  type FinishedTool,
  withDeliverable,
} from './deliverables.ts';
import { modelTakesEffort } from './models.ts';
import { type AgentTask, applyToolToTasks } from './tasks.ts';

export type ToolStatus = 'running' | 'done' | 'failed';
export type NoticeCode =
  'compacted' | 'failed' | 'rate_limited' | 'account_changed' | EngineNoticeCode;

export type AccountChange = Omit<EventPayload<'session.account_changed'>, 'sessionId'>;

export type TranscriptItem =
  | {
      kind: 'user';
      id: string;
      at: string;
      text: string;
      attachments: Attachment[];
      requestId: string | null;
    }
  | { kind: 'assistant'; id: string; at: string; text: string; agentToolUseId: string | null }
  | { kind: 'thinking'; id: string; at: string; text: string; agentToolUseId: string | null }
  | {
      kind: 'tool';
      id: string;
      at: string;
      name: string;
      input: Record<string, unknown>;
      agentToolUseId: string | null;
      status: ToolStatus;
      output: string;
      truncated: boolean;
      finishedAt: string | null;
      heldInLine?: boolean;
      ranSince?: string;
    }
  | { kind: 'deliverable'; id: string; at: string; deliverable: Deliverable; isUpdate: boolean }
  | { kind: 'loop_finished'; id: string; at: string; loop: FinishedLoop }
  | {
      kind: 'turn';
      id: string;
      at: string;
      outcome: string;
      isError: boolean;
      result: string;
      costUsd: number;
      durationMs: number;
    }
  | {
      kind: 'notice';
      id: string;
      at: string;
      code: NoticeCode;
      level: NoticeLevel;
      detail: string;
      accountChange?: AccountChange;
    };

export interface AgentNode {
  id: string;
  toolUseId: string | null;
  parentAgentId: string | null;
  name: string | null;
  ordinal: number;
  typeOrdinal: number;
  description: string;
  agentType: string | null;
  taskType: string | null;
  model: string | null;
  modelObserved: boolean;
  effort: string | null;
  effortObserved: boolean;
  background: boolean;
  status: AgentStatus;
  startedAt: string;
  finishedAt: string | null;
  totalTokens: number;
  toolUses: number;
  durationMs: number;
  lastToolName: string | null;
  summary: string | null;
  report: string | null;
}

export type SessionDetails = Omit<EventPayload<'session.initialized'>, 'sessionId'>;

export interface MainAgent {
  model: string | null;
  effort: string | null;
}

export interface TranscriptState {
  sessionId: string;
  lastEventId: number;
  main: MainAgent;
  items: TranscriptItem[];
  toolIndex: Record<string, number>;
  agents: Record<string, AgentNode>;
  tasks: AgentTask[];
  deliverables: Deliverable[];
  details: SessionDetails | null;
  models: ModelOption[];
  agentTypes: AgentType[];
  instructions: LoadedInstruction[];
  background: Record<string, BackgroundWork>;
}

export interface BackgroundWork {
  id: string;
  toolUseId: string | null;
  description: string;
  taskType: string | null;
  status: AgentStatus;
  startedAt: string;
  finishedAt: string | null;
  summary: string;
  needsRelaunch: boolean;
}

export function emptyTranscript(sessionId: string): TranscriptState {
  return {
    sessionId,
    lastEventId: 0,
    main: { model: null, effort: null },
    items: [],
    toolIndex: {},
    agents: {},
    tasks: [],
    deliverables: [],
    details: null,
    models: [],
    agentTypes: [],
    instructions: [],
    background: {},
  };
}

export function applyToTranscript(state: TranscriptState, event: EventEnvelope): TranscriptState {
  if (!belongsTo(state.sessionId, event) || event.id <= state.lastEventId) return state;
  return { ...reduce(state, event), lastEventId: event.id };
}

function belongsTo(sessionId: string, event: EventEnvelope): boolean {
  return 'sessionId' in event.payload && event.payload.sessionId === sessionId;
}

function reduce(state: TranscriptState, event: EventEnvelope): TranscriptState {
  switch (event.type) {
    case 'session.initialized': {
      const { sessionId: _sessionId, ...details } = event.payload;
      return {
        ...state,
        details,
        main: {
          model: state.main.model ?? details.model,
          effort: state.main.effort ?? details.effort,
        },
      };
    }
    case 'session.instructions_loaded': {
      const { instruction } = event.payload;
      if (state.instructions.some((loaded) => loaded.path === instruction.path)) return state;
      return { ...state, instructions: [...state.instructions, instruction] };
    }
    case 'session.capabilities':
      return withoutEffortTheModelDoesNotTake({
        ...state,
        models: event.payload.models,
        agentTypes: event.payload.agentTypes,
      });
    case 'message.user':
      return withItem(state, {
        kind: 'user',
        id: event.payload.messageId,
        at: event.at,
        text: event.payload.text,
        attachments: event.payload.attachments,
        requestId: event.payload.requestId,
      });
    case 'message.assistant':
      return withItem(state, {
        kind: event.payload.kind === 'thinking' ? 'thinking' : 'assistant',
        id: `${event.payload.messageId}:${event.id}`,
        at: event.at,
        text: event.payload.text,
        agentToolUseId: event.payload.agentToolUseId,
      });
    case 'tool.started': {
      if (state.toolIndex[event.payload.toolUseId] !== undefined) return state;
      const next = withItem(state, {
        kind: 'tool',
        id: event.payload.toolUseId,
        at: event.at,
        name: event.payload.name,
        input: event.payload.input,
        agentToolUseId: event.payload.agentToolUseId,
        status: 'running',
        output: '',
        truncated: false,
        finishedAt: null,
      });
      const indexed = {
        ...next,
        toolIndex: { ...next.toolIndex, [event.payload.toolUseId]: state.items.length },
      };
      const handedBack = reportHandedBack(state, event.payload);
      return handedBack ? withAgent(indexed, handedBack) : indexed;
    }
    case 'tool.finished':
      return withFinishedTool(state, event);
    case 'heavy.queued':
      return withTool(state, event.payload.toolUseId, { heldInLine: true });
    case 'heavy.started':
      return withTool(state, event.payload.toolUseId, { heldInLine: false, ranSince: event.at });
    case 'agent.spawned': {
      const {
        sessionId: _sessionId,
        agentId,
        requestedModel,
        requestedEffort,
        ...rest
      } = event.payload;
      if (state.agents[agentId] || !isAgentTaskType(rest.taskType)) return state;
      const existing = Object.values(state.agents);
      const parent = inheritedFrom(state, rest.parentAgentId);
      const model = requestedModel ?? modelOfType(state.agentTypes, rest.agentType) ?? parent.model;
      const agent: AgentNode = {
        id: agentId,
        ...rest,
        ordinal: existing.length + 1,
        typeOrdinal: existing.filter((other) => other.agentType === rest.agentType).length + 1,
        model,
        modelObserved: false,
        effort: requestedEffort ?? inheritedEffort(state, model, parent),
        effortObserved: false,
        status: 'running',
        startedAt: event.at,
        finishedAt: null,
        totalTokens: 0,
        toolUses: 0,
        durationMs: 0,
        lastToolName: null,
        summary: null,
        report: null,
      };
      return { ...state, agents: { ...state.agents, [agentId]: agent } };
    }
    case 'agent.observed': {
      const { agentId, agentToolUseId, model, effort } = event.payload;
      if (agentId === null && agentToolUseId === null) {
        const main = { model: model ?? state.main.model, effort: effort ?? state.main.effort };
        return withInheritedIdentity({ ...state, main });
      }
      const agent =
        (agentId ? state.agents[agentId] : undefined) ??
        (agentToolUseId ? agentOfToolUse(state, agentToolUseId) : null);
      if (!agent) return state;
      return withAgent(state, {
        ...agent,
        ...typeResolvedBy(state, agent, event.payload.agentType ?? null),
        model: model ?? agent.model,
        modelObserved: agent.modelObserved || model !== null,
        effort: effort ?? agent.effort,
        effortObserved: agent.effortObserved || effort !== null,
      });
    }
    case 'agent.progress': {
      const agent = state.agents[event.payload.agentId];
      if (!agent) return state;
      const { totalTokens, toolUses, durationMs, lastToolName, summary } = event.payload;
      return withAgent(state, {
        ...agent,
        totalTokens,
        toolUses,
        durationMs,
        lastToolName: lastWorkTool(lastToolName) ?? agent.lastToolName,
        summary: summary ?? agent.summary,
      });
    }
    case 'agent.finished': {
      const agent = state.agents[event.payload.agentId];
      if (!agent) return state;
      return withAgent(state, {
        ...agent,
        status: event.payload.status,
        finishedAt: event.at,
        summary: agent.report === null ? event.payload.summary || agent.summary : agent.summary,
      });
    }
    case 'loop.finished': {
      const { loop } = event.payload;
      const shown = state.items.findIndex(
        (item) =>
          item.kind === 'loop_finished' &&
          item.loop.scope === loop.scope &&
          item.loop.endedAt === loop.endedAt,
      );
      if (shown === -1) {
        return withItem(state, {
          kind: 'loop_finished',
          id: `loop:${event.id}`,
          at: event.at,
          loop,
        });
      }
      const items = state.items.slice();
      const known = items[shown];
      if (known?.kind === 'loop_finished') items[shown] = { ...known, loop };
      return { ...state, items };
    }
    case 'turn.finished':
      return withItem(state, {
        kind: 'turn',
        id: `turn:${event.id}`,
        at: event.at,
        outcome: event.payload.outcome,
        isError: event.payload.isError,
        result: event.payload.result,
        costUsd: event.payload.costUsd,
        durationMs: event.payload.durationMs,
      });
    case 'session.context_compacted':
      return withNotice(state, event, 'compacted', 'info', event.payload.trigger);
    case 'session.notice':
      return withNotice(state, event, event.payload.code, event.payload.level, event.payload.text);
    case 'session.failed':
      return withNotice(state, event, 'failed', 'error', event.payload.message);
    case 'background.started': {
      const { sessionId: _sessionId, taskId, ...rest } = event.payload;
      if (state.background[taskId]) return state;
      const work: BackgroundWork = {
        id: taskId,
        ...rest,
        status: 'running',
        startedAt: event.at,
        finishedAt: null,
        summary: '',
        needsRelaunch: false,
      };
      return { ...state, background: { ...state.background, [taskId]: work } };
    }
    case 'background.finished': {
      const work = state.background[event.payload.taskId];
      if (!work) return state;
      return {
        ...state,
        background: {
          ...state.background,
          [work.id]: {
            ...work,
            status: event.payload.status,
            finishedAt: event.at,
            summary: event.payload.summary,
            needsRelaunch: event.payload.processEnded === true,
          },
        },
      };
    }
    case 'session.reopened':
      return {
        ...state,
        background: Object.fromEntries(
          Object.entries(state.background).map(([id, work]) => [
            id,
            work.needsRelaunch ? { ...work, needsRelaunch: false } : work,
          ]),
        ),
      };
    case 'session.account_changed': {
      const { sessionId: _sessionId, ...accountChange } = event.payload;
      if (accountChange.previousAccountId === null) return state;
      const noticed = withNotice(state, event, 'account_changed', 'info', accountChange.accountId);
      const last = noticed.items.at(-1);
      if (last?.kind !== 'notice') return noticed;
      return { ...noticed, items: [...noticed.items.slice(0, -1), { ...last, accountChange }] };
    }
    case 'usage.rate_limited':
      return event.payload.status === 'allowed'
        ? state
        : withNotice(state, event, 'rate_limited', 'warning', event.payload.resetsAt ?? '');
    default:
      return state;
  }
}

function withTool(
  state: TranscriptState,
  toolUseId: string,
  patch: { heldInLine: boolean; ranSince?: string },
): TranscriptState {
  const index = state.toolIndex[toolUseId];
  const item = index === undefined ? undefined : state.items[index];
  if (index === undefined || item?.kind !== 'tool') return state;
  const items = state.items.slice();
  items[index] = { ...item, ...patch };
  return { ...state, items };
}

function withFinishedTool(
  state: TranscriptState,
  event: EventEnvelope & { type: 'tool.finished' },
): TranscriptState {
  const index = state.toolIndex[event.payload.toolUseId];
  const item = index === undefined ? undefined : state.items[index];
  if (index === undefined || item?.kind !== 'tool') return state;
  const { isError, output, truncated, structured } = event.payload;
  const items = state.items.slice();
  items[index] = {
    ...item,
    status: isError ? 'failed' : 'done',
    output,
    truncated,
    finishedAt: event.at,
  };
  if (isError) return { ...state, items };
  const finished: FinishedTool = {
    toolUseId: item.id,
    name: item.name,
    input: item.input,
    output,
    structured,
    byMainAgent: item.agentToolUseId === null,
    isError: event.payload.isError,
    at: event.at,
  };
  const next = { ...state, items, tasks: applyToolToTasks(state.tasks, finished) };
  const made = deliverableFrom(finished);
  if (!made) return next;
  const { deliverables, delivered, isUpdate } = withDeliverable(state.deliverables, made);
  return withItem(
    { ...next, deliverables },
    {
      kind: 'deliverable',
      id: `deliverable:${made.toolUseId}`,
      at: event.at,
      deliverable: delivered,
      isUpdate,
    },
  );
}

function withItem(state: TranscriptState, item: TranscriptItem): TranscriptState {
  return { ...state, items: [...state.items, item] };
}

const HANDBACK_TOOL = 'SubagentHandback';

function lastWorkTool(toolName: string | null): string | null {
  return toolName === HANDBACK_TOOL ? null : toolName;
}

function reportHandedBack(
  state: TranscriptState,
  call: EventPayload<'tool.started'>,
): AgentNode | null {
  if (call.name !== HANDBACK_TOOL || call.agentToolUseId === null) return null;
  const agent = agentOfToolUse(state, call.agentToolUseId);
  const { message } = call.input;
  if (!agent || typeof message !== 'string' || message.trim() === '') return null;
  return { ...agent, report: message };
}

const INHERITS_MODEL = 'inherit';

function modelOfType(agentTypes: AgentType[], agentType: string | null): string | null {
  const model = agentTypes.find((type) => type.name === agentType)?.model ?? null;
  return model === INHERITS_MODEL ? null : model;
}

function inheritedFrom(state: TranscriptState, parentAgentId: string | null): MainAgent {
  const parent = parentAgentId ? state.agents[parentAgentId] : undefined;
  return parent ? { model: parent.model, effort: parent.effort } : state.main;
}

function inheritedEffort(
  state: TranscriptState,
  model: string | null,
  parent: MainAgent,
): string | null {
  return modelTakesEffort(state.models, model) === false ? null : parent.effort;
}

function withInheritedIdentity(state: TranscriptState): TranscriptState {
  const waiting = Object.values(state.agents).filter(
    (agent) => agent.model === null || agent.effort === null,
  );
  return waiting.reduce((next, agent) => {
    const parent = inheritedFrom(next, agent.parentAgentId);
    const model = agent.model ?? parent.model;
    return withAgent(next, {
      ...agent,
      model,
      effort: agent.effort ?? inheritedEffort(next, model, parent),
    });
  }, state);
}

function withoutEffortTheModelDoesNotTake(state: TranscriptState): TranscriptState {
  return Object.values(state.agents).reduce(
    (next, agent) =>
      !agent.effortObserved && modelTakesEffort(state.models, agent.model) === false
        ? withAgent(next, { ...agent, effort: null })
        : next,
    state,
  );
}

function typeResolvedBy(
  state: TranscriptState,
  agent: AgentNode,
  agentType: string | null,
): Pick<AgentNode, 'agentType' | 'typeOrdinal'> {
  if (agent.agentType !== null || agentType === null) {
    return { agentType: agent.agentType, typeOrdinal: agent.typeOrdinal };
  }
  const earlierOfTheType = Object.values(state.agents).filter(
    (other) => other.agentType === agentType && other.ordinal < agent.ordinal,
  );
  return { agentType, typeOrdinal: earlierOfTheType.length + 1 };
}

function withAgent(state: TranscriptState, agent: AgentNode): TranscriptState {
  return { ...state, agents: { ...state.agents, [agent.id]: agent } };
}

function withNotice(
  state: TranscriptState,
  event: EventEnvelope,
  code: NoticeCode,
  level: NoticeLevel,
  detail: string,
): TranscriptState {
  return withItem(state, {
    kind: 'notice',
    id: `notice:${event.id}`,
    at: event.at,
    code,
    level,
    detail,
  });
}

export function agentsInOrder(state: TranscriptState): AgentNode[] {
  return Object.values(state.agents).sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

export function agentsRunningFirst(state: TranscriptState): AgentNode[] {
  const inOrder = agentsInOrder(state);
  const running = inOrder.filter((agent) => agent.status === 'running');
  const ended = inOrder
    .filter((agent) => agent.status !== 'running')
    .sort((a, b) => (b.finishedAt ?? b.startedAt).localeCompare(a.finishedAt ?? a.startedAt));
  return [...running, ...ended];
}

export function agentOfToolUse(state: TranscriptState, toolUseId: string): AgentNode | null {
  return Object.values(state.agents).find((agent) => agent.toolUseId === toolUseId) ?? null;
}

export function agentLabel(
  agent: Pick<AgentNode, 'name' | 'agentType' | 'typeOrdinal'>,
): string | null {
  if (agent.name) return agent.name;
  return agent.agentType ? `${agent.agentType} ${agent.typeOrdinal}` : null;
}

export function identityOf(state: TranscriptState, agentId: string | null): AgentIdentity {
  const agent = agentId ? state.agents[agentId] : undefined;
  if (!agent) {
    return {
      agentId: null,
      name: null,
      agentType: null,
      model: state.main.model,
      effort: state.main.effort,
    };
  }
  return {
    agentId: agent.id,
    name: agentLabel(agent),
    agentType: agent.agentType,
    model: agent.model,
    effort: agent.effort,
  };
}

export interface WorkToRelaunch {
  description: string;
  command: string | null;
}

export function workToRelaunch(state: TranscriptState): WorkToRelaunch[] {
  return Object.values(state.background)
    .filter((work) => work.needsRelaunch)
    .map((work) => {
      const index = work.toolUseId === null ? undefined : state.toolIndex[work.toolUseId];
      const tool = index === undefined ? undefined : state.items[index];
      const command = tool?.kind === 'tool' ? tool.input.command : null;
      return {
        description: work.description,
        command: typeof command === 'string' ? command : null,
      };
    });
}
