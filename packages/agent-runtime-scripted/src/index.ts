import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  AgentRuntime,
  ConversationInfo,
  OutgoingMessage,
  RuntimeAccount,
  RuntimeSession,
  RuntimeUsage,
  SessionHandlers,
  StartSessionOptions,
} from '@crowd-control/agent-runtime';
import {
  type AttentionResolution,
  type DomainEvent,
  HAND_OVER_TOOL,
  parseTriageCandidate,
} from '@crowd-control/protocol';
import { deniedByRuleMessage, ruleThatDenies } from './deny-rules.ts';

export const SCRIPTED_MODEL = 'scripted-model';
export const SCRIPTED_EFFORT = 'high';
export const SCRIPTED_VERSION = '0.0.0-scripted';
export const WRITE_TOOL_USE_ID = 'scripted-write';
export const QUESTION_TOOL_USE_ID = 'scripted-question';
export const SUBAGENT_TOOL_USE_ID = 'scripted-agent';
export const SUBAGENT_ID = 'scripted-subagent';
export const HOURS_QUESTION = 'How many hours should I log?';
export const SLOW_REQUEST_MARKER = 'slowly';
export const LIMIT_REQUEST_MARKER = 'until the limit';
export const REVIEW_REQUEST_MARKER = 'with reviewers';
export const GATE_REQUEST_MARKER = 'run the gate';
export const SCRIPTED_GATE_COMMAND = 'shop-gate --all';
export const SCRIPTED_PAGE_URL = 'https://pages.test/review';
export const FINISH_LOOP_MARKER = 'finish the loop';
export const SCRIPTED_LOOP_TO_FINISH = 'to-finish';
const SCRIPTED_LOOP_END = '2026-11-25T12:00:00Z';
export const SCRIPTED_REPORT_FILE = 'report.md';
export const REVIEWERS_QUESTION = 'The first reviewer failed the change. Wait for the second one?';
export const SCRIPTED_REPORT = [
  '# Review of the change',
  '',
  '**Verdict: failed.** Two blocking findings.',
  '',
  '## Findings',
  '',
  '1. The total ignores the discount.',
  '2. The form accepts an empty name.',
  '',
  '## What to do',
  '',
  'Fix both and run the tests again.',
].join('\n');
export const SCRIPTED_REPORT_POINTER =
  "This agent's report was delivered to you as a message. Read it there; it is not repeated here.";
const CONTINUATION_MARKER = 'reached its usage limit';
const LIMIT_WINDOW_MS = 1000 * 60 * 60; // 1 h

export const SCRIPTED_CONVERSATION_ID = 'scripted-conversation';
export const SCRIPTED_CONVERSATIONS: ConversationInfo[] = [
  {
    claudeSessionId: SCRIPTED_CONVERSATION_ID,
    title: 'Release checks in parallel',
    firstPrompt: 'Make the release checks run in parallel',
    lastModifiedAt: '2026-11-24T18:00:00.000Z',
    createdAt: '2026-11-24T12:00:00.000Z',
    gitBranch: 'ci/parallel-release-jobs',
    sizeBytes: 120_000,
  },
  {
    claudeSessionId: 'scripted-older-conversation',
    title: 'Supplier form',
    firstPrompt: 'Build the supplier form',
    lastModifiedAt: '2026-11-20T10:00:00.000Z',
    createdAt: null,
    gitBranch: null,
    sizeBytes: null,
  },
];

const STEP_DELAY_MS = 30;
const SLOW_STEP_DELAY_MS = 60_000;

export interface ScriptedRuntimeOptions {
  stepDelayMs?: number;
}

export function createScriptedRuntime(options: ScriptedRuntimeOptions = {}): AgentRuntime {
  const stepDelayMs = options.stepDelayMs ?? STEP_DELAY_MS;
  return {
    startSession: (session) => startScriptedSession(session, stepDelayMs),
    inspectAccount: (configDirectory) => {
      const account = scriptedAccount(configDirectory);
      return Promise.resolve({ account, usage: account ? scriptedUsage(configDirectory) : null });
    },
    listConversations: () => Promise.resolve(SCRIPTED_CONVERSATIONS),
    conversationTitle: (_directory, claudeSessionId) =>
      Promise.resolve(
        SCRIPTED_CONVERSATIONS.find(
          (conversation) => conversation.claudeSessionId === claudeSessionId,
        )?.title ?? null,
      ),
    readHistory: ({ sessionId, claudeSessionId }) =>
      Promise.resolve(scriptedHistory(sessionId, claudeSessionId)),
  };
}

export const SCRIPTED_LOGIN_FILE = 'scripted-login';

function scriptedAccount(configDirectory: string | null): RuntimeAccount | null {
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

function scriptedUsage(configDirectory: string | null): RuntimeUsage {
  const resetsAt = new Date(Date.now() + LIMIT_WINDOW_MS).toISOString();
  return {
    windows: [
      {
        limitType: 'five_hour',
        label: null,
        utilization: configDirectory === null ? 0.42 : 0.07,
        resetsAt,
      },
      { limitType: 'seven_day', label: null, utilization: 0.18, resetsAt },
      { limitType: 'model:Opus', label: 'Opus', utilization: 0.64, resetsAt },
    ],
  };
}

function startScriptedSession(options: StartSessionOptions, stepDelayMs: number): RuntimeSession {
  const { sessionId, handlers } = options;
  let closed = false;
  let turn = 0;
  let cancelCurrentTurn: (() => void) | null = null;
  let queue: Promise<void> = Promise.resolve();

  const emit = (event: DomainEvent) => {
    if (!closed) handlers.onEvent(event);
  };

  emit({
    type: 'session.capabilities',
    payload: {
      sessionId,
      models: [
        {
          value: 'opus',
          displayName: 'Opus',
          description: 'Deep work',
          effortLevels: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
        { value: 'haiku', displayName: 'Haiku', description: 'Quick work', effortLevels: [] },
      ],
      agentTypes: [
        { name: 'general-purpose', description: 'Any task', model: null },
        { name: 'code-review', description: 'Reviews a diff', model: 'sonnet' },
      ],
    },
  });

  const pause = (milliseconds: number) =>
    new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        cancelCurrentTurn = null;
        resolve(true);
      }, milliseconds);
      cancelCurrentTurn = () => {
        clearTimeout(timer);
        cancelCurrentTurn = null;
        resolve(false);
      };
    });

  function say(turnId: string, text: string): void {
    emit({
      type: 'message.assistant',
      payload: {
        sessionId,
        messageId: `${turnId}-${text}`,
        agentToolUseId: null,
        kind: 'text',
        text,
      },
    });
  }

  async function runTheGate(message: OutgoingMessage, turnId: string): Promise<boolean> {
    const call = `${sessionId}-${turnId}-gate`;
    emit(toolStarted(sessionId, call, 'Bash', { command: SCRIPTED_GATE_COMMAND }));
    const interruption = new AbortController();
    cancelCurrentTurn = () => {
      interruption.abort();
    };
    await handlers.onToolAboutToRun?.(
      {
        toolUseId: call,
        toolName: 'Bash',
        agentId: null,
        input: { command: SCRIPTED_GATE_COMMAND },
      },
      interruption.signal,
    );
    if (interruption.signal.aborted) {
      emit(toolFinished(sessionId, call, 'interrupted', null, true));
      return false;
    }
    say(turnId, 'The gate runs.');
    const slow = message.text.includes(SLOW_REQUEST_MARKER);
    const finished = await pause(slow ? SLOW_STEP_DELAY_MS : stepDelayMs);
    emit(toolFinished(sessionId, call, finished ? 'green' : 'interrupted', null, !finished));
    if (finished) say(turnId, 'The gate is green.');
    return finished;
  }

  async function workOf(message: OutgoingMessage, turnId: string): Promise<boolean> {
    if (message.text.includes(GATE_REQUEST_MARKER)) return runTheGate(message, turnId);
    if (message.text.includes(SLOW_REQUEST_MARKER)) return pause(SLOW_STEP_DELAY_MS);
    if (message.text.includes(CONTINUATION_MARKER)) {
      say(turnId, 'Continuing on the other account. Nothing was left to do.');
      return true;
    }
    if (message.text.includes(LIMIT_REQUEST_MARKER)) {
      say(turnId, 'I started the work and the account reached its limit.');
      emit({
        type: 'usage.rate_limited',
        payload: {
          sessionId,
          status: 'rejected',
          resetsAt: new Date(Date.now() + LIMIT_WINDOW_MS).toISOString(),
          limitType: 'five_hour',
          utilization: 1,
          usingOverage: false,
        },
      });
      return false;
    }
    if (message.text.includes(REVIEW_REQUEST_MARKER)) {
      return scriptedReview(sessionId, turnId, handlers, emit);
    }
    if (message.text.includes(FINISH_LOOP_MARKER)) {
      say(turnId, 'Everything is delivered. I close the loop.');
      closeScriptedLoop(sessionId, turnId, options.cwd, emit);
      say(turnId, 'The loop is finished.');
      return true;
    }
    return scriptedWork({
      sessionId,
      turnId,
      message,
      handlers,
      emit,
      step: () => pause(stepDelayMs),
      deniedRules: options.deniedRules ?? [],
    });
  }

  async function runTurn(message: OutgoingMessage): Promise<void> {
    if (closed) return;
    turn += 1;
    const turnId = `turn-${String(turn)}`;
    emit({ type: 'session.state_changed', payload: { sessionId, state: 'working' } });
    emit(initialized(sessionId, options.cwd, options.permissionMode));
    handlers.onLive({
      live: 'activity',
      sessionId,
      agentToolUseId: null,
      activity: { kind: 'thinking', tokens: 1200 },
    });
    emit({
      type: 'agent.observed',
      payload: {
        sessionId,
        agentId: null,
        agentToolUseId: null,
        model: SCRIPTED_MODEL,
        effort: SCRIPTED_EFFORT,
      },
    });

    const triage = options.toolset
      ? scriptedTriageAnswer(options.instructions, message.text)
      : null;
    if (triage !== null) say(turnId, triage);
    const finished = triage !== null || (await workOf(message, turnId));

    emit({
      type: 'turn.finished',
      payload: {
        sessionId,
        outcome: finished ? 'success' : 'error_during_execution',
        isError: !finished,
        result: triage ?? (finished ? 'done' : 'interrupted'),
        costUsd: 0.01,
        durationMs: 100,
        turns: 1,
        inputTokens: 10,
        outputTokens: 20,
        answeredMessageIds: [message.messageId],
      },
    });
    emit({ type: 'session.state_changed', payload: { sessionId, state: 'idle' } });
  }

  return {
    send(message) {
      queue = queue.then(() => runTurn(message));
    },
    interrupt() {
      cancelCurrentTurn?.();
      return Promise.resolve();
    },
    setPermissionMode(mode) {
      return Promise.resolve(mode);
    },
    setEngine() {
      return Promise.resolve();
    },
    close() {
      if (closed) return;
      cancelCurrentTurn?.();
      closed = true;
      handlers.onClosed();
    },
  };
}

export function scriptedTriageAnswer(instructions: string | null, text: string): string {
  const candidates = (instructions ?? '')
    .split('\n')
    .flatMap((line) => parseTriageCandidate(line) ?? []);
  const asked = text.toLowerCase();
  const cited = candidates.find((candidate) => asked.includes(candidate.name.toLowerCase()));
  return JSON.stringify(
    cited
      ? { projectId: cited.id, reason: `O pedido cita ${cited.name}.` }
      : { projectId: null, reason: 'O pedido não cita nenhum projeto registrado.' },
  );
}

function closeScriptedLoop(
  sessionId: string,
  turnId: string,
  cwd: string,
  emit: (event: DomainEvent) => void,
): void {
  const ledger = join(cwd, '.claude', 'loops', `${SCRIPTED_LOOP_TO_FINISH}.md`);
  const call = `${turnId}-ledger-edit`;
  emit(
    toolStarted(sessionId, call, 'Edit', {
      file_path: ledger,
      old_string: 'status:  RUNNING',
      new_string: 'status:  DONE',
    }),
  );
  if (existsSync(ledger)) {
    const closed = readFileSync(ledger, 'utf8')
      .replace(/^status:.*$/m, 'status:  DONE')
      .replace(/^ended:.*$/m, `ended:   ${SCRIPTED_LOOP_END}`);
    writeFileSync(ledger, closed);
  }
  emit(toolFinished(sessionId, call, 'The file was updated.', null));
}

function reviewerSpawned(
  sessionId: string,
  agentId: string,
  toolUseId: string,
  identity: { name: string; agentType: string | null },
): DomainEvent {
  return {
    type: 'agent.spawned',
    payload: {
      sessionId,
      agentId,
      toolUseId,
      parentAgentId: null,
      description: `Review by ${identity.name}`,
      taskType: 'local_agent',
      requestedModel: null,
      requestedEffort: null,
      background: true,
      ...identity,
    },
  };
}

async function scriptedReview(
  sessionId: string,
  turnId: string,
  handlers: SessionHandlers,
  emit: (event: DomainEvent) => void,
): Promise<boolean> {
  const say = (text: string) => {
    emit({
      type: 'message.assistant',
      payload: {
        sessionId,
        messageId: `${turnId}-${text}`,
        agentToolUseId: null,
        kind: 'text',
        text,
      },
    });
  };
  const first = { call: `${turnId}-first-call`, id: `${turnId}-first-reviewer` };
  const second = { call: `${turnId}-second-call`, id: `${turnId}-second-reviewer` };

  say('Two reviewers are reading the change.');
  emit(toolStarted(sessionId, first.call, 'Agent', { description: 'Review by correctness' }));
  emit(
    reviewerSpawned(sessionId, first.id, first.call, {
      name: 'correctness',
      agentType: 'code-review',
    }),
  );
  emit(toolFinished(sessionId, first.call, 'launched', null));
  emit(toolStarted(sessionId, second.call, 'Agent', { description: 'Review by lessons' }));
  emit(reviewerSpawned(sessionId, second.id, second.call, { name: 'lessons', agentType: null }));
  emit(toolFinished(sessionId, second.call, 'launched', null));
  emit({
    type: 'agent.observed',
    payload: {
      sessionId,
      agentId: second.id,
      agentToolUseId: null,
      model: null,
      effort: 'low',
      agentType: 'general-purpose',
    },
  });

  const handback = `${turnId}-first-handback`;
  emit({
    type: 'tool.started',
    payload: {
      sessionId,
      toolUseId: handback,
      agentToolUseId: first.call,
      name: 'SubagentHandback',
      input: { message: SCRIPTED_REPORT },
    },
  });
  emit(toolFinished(sessionId, handback, 'delivered', null));
  emit({
    type: 'agent.finished',
    payload: {
      sessionId,
      agentId: first.id,
      status: 'completed',
      summary: SCRIPTED_REPORT_POINTER,
    },
  });

  const questionCall = `${turnId}-reviewers-question`;
  emit(toolStarted(sessionId, questionCall, 'AskUserQuestion', {}));
  await ask(handlers, {
    requestId: questionCall,
    toolName: 'AskUserQuestion',
    toolUseId: questionCall,
    title: '',
    input: {},
    canRemember: false,
    questions: [
      {
        question: REVIEWERS_QUESTION,
        header: 'Reviewers',
        multiSelect: false,
        options: [
          { label: 'Wait', description: 'The second reviewer is still reading.' },
          { label: 'Fix now', description: 'Start on what the first one found.' },
        ],
      },
    ],
  });
  emit(toolFinished(sessionId, questionCall, 'answered', null));
  emit({
    type: 'agent.finished',
    payload: {
      sessionId,
      agentId: second.id,
      status: 'completed',
      summary: 'No lesson was broken.',
    },
  });
  const pageCall = `${turnId}-review-page`;
  emit(toolStarted(sessionId, pageCall, 'Artifact', { file_path: 'review.html' }));
  emit(
    toolFinished(sessionId, pageCall, 'published', {
      url: SCRIPTED_PAGE_URL,
      title: 'Review page',
    }),
  );
  const fileCall = `${turnId}-review-file`;
  emit(
    toolStarted(sessionId, fileCall, HAND_OVER_TOOL, {
      title: 'Review report',
      path: SCRIPTED_REPORT_FILE,
      note: 'What each reviewer found.',
    }),
  );
  emit(toolFinished(sessionId, fileCall, 'Handed over: Review report', null));
  say('Both reviewers are done.');
  return true;
}

interface ScriptedWork {
  sessionId: string;
  turnId: string;
  message: OutgoingMessage;
  handlers: SessionHandlers;
  emit: (event: DomainEvent) => void;
  step: () => Promise<boolean>;
  deniedRules: readonly string[];
}

async function scriptedWork({
  sessionId,
  turnId,
  message,
  handlers,
  emit,
  step,
  deniedRules,
}: ScriptedWork): Promise<boolean> {
  const say = (text: string, agentToolUseId: string | null = null) => {
    emit({
      type: 'message.assistant',
      payload: { sessionId, messageId: `${turnId}-${text}`, agentToolUseId, kind: 'text', text },
    });
  };

  say(`I received ${String(message.images.length)} image(s) with the request: ${message.text}`);
  if (!(await step())) return false;

  const createdTask = `${turnId}-task-create`;
  emit(
    toolStarted(sessionId, createdTask, 'TaskCreate', {
      subject: 'Leave the draft',
      description: '',
    }),
  );
  emit(
    toolFinished(sessionId, createdTask, 'created', {
      task: { id: turnId, subject: 'Leave the draft' },
    }),
  );

  const agentCall = `${turnId}-${SUBAGENT_TOOL_USE_ID}`;
  const agentId = `${turnId}-${SUBAGENT_ID}`;
  emit(
    toolStarted(sessionId, agentCall, 'Agent', {
      description: 'Check the review',
      subagent_type: 'general-purpose',
      name: 'checker',
      model: 'haiku',
      effort: 'low',
    }),
  );
  emit({
    type: 'agent.spawned',
    payload: {
      sessionId,
      agentId,
      toolUseId: agentCall,
      parentAgentId: null,
      name: 'checker',
      description: 'Check the review',
      agentType: 'general-purpose',
      taskType: 'local_agent',
      requestedModel: 'haiku',
      requestedEffort: 'low',
      background: false,
    },
  });
  say('The review is still a draft.', agentCall);
  emit({
    type: 'agent.finished',
    payload: { sessionId, agentId, status: 'completed', summary: 'Draft.' },
  });
  emit(toolFinished(sessionId, agentCall, 'Draft.', null));
  if (!(await step())) return false;

  const writeCall = `${turnId}-${WRITE_TOOL_USE_ID}`;
  const writeInput = { file_path: 'notes.txt', content: 'hello' };
  emit(toolStarted(sessionId, writeCall, 'Write', writeInput));
  const denyingRule = ruleThatDenies(deniedRules, 'Write', writeInput);
  const permission: AttentionResolution =
    denyingRule === null
      ? await ask(handlers, {
          requestId: `${turnId}-permission`,
          toolName: 'Write',
          toolUseId: writeCall,
          title: '',
          input: writeInput,
          canRemember: true,
        })
      : { decision: 'deny', message: '' };
  emit(
    toolFinished(
      sessionId,
      writeCall,
      denyingRule !== null
        ? deniedByRuleMessage('Write', denyingRule)
        : permission.decision === 'allow'
          ? 'File created.'
          : 'The person declined.',
      null,
      permission.decision !== 'allow',
    ),
  );
  if (!(await step())) return false;

  const questionCall = `${turnId}-${QUESTION_TOOL_USE_ID}`;
  emit(toolStarted(sessionId, questionCall, 'AskUserQuestion', {}));
  const answer = await ask(handlers, {
    requestId: `${turnId}-question`,
    toolName: 'AskUserQuestion',
    toolUseId: questionCall,
    title: '',
    input: {},
    canRemember: false,
    questions: [
      {
        question: HOURS_QUESTION,
        header: 'Hours',
        multiSelect: false,
        options: [
          { label: '1 hour', description: 'The review only.' },
          { label: '2 hours', description: 'The review and the fixes.' },
        ],
      },
    ],
  });
  emit(toolFinished(sessionId, questionCall, 'answered', null));
  const hours =
    answer.decision === 'allow' ? String(answer.answers[HOURS_QUESTION] ?? '') : 'nothing';
  say(
    `Done. The write was ${permission.decision === 'allow' ? 'allowed' : 'declined'} and I will log ${hours}.`,
  );
  return true;
}

function ask(
  handlers: SessionHandlers,
  request: {
    requestId: string;
    toolName: string;
    toolUseId: string;
    title: string;
    input: Record<string, unknown>;
    canRemember: boolean;
    questions?: Parameters<SessionHandlers['onPermissionRequest']>[0]['questions'];
  },
): Promise<AttentionResolution> {
  return handlers.onPermissionRequest({
    origin: 'ask',
    agentId: null,
    description: '',
    reason: null,
    startsOnDecline: false,
    questions: [],
    ...request,
  });
}

function initialized(sessionId: string, cwd: string, permissionMode: string): DomainEvent {
  return {
    type: 'session.initialized',
    payload: {
      sessionId,
      claudeSessionId: `scripted-${sessionId}`,
      claudeCodeVersion: SCRIPTED_VERSION,
      model: SCRIPTED_MODEL,
      effort: null,
      permissionMode,
      cwd,
      authentication: 'none',
      skills: ['implement', 'review', 'deliver'],
      slashCommands: ['implement', 'review', 'deliver'],
      agents: ['general-purpose'],
      mcpServers: [],
    },
  };
}

function toolStarted(
  sessionId: string,
  toolUseId: string,
  name: string,
  input: Record<string, unknown>,
): DomainEvent {
  return {
    type: 'tool.started',
    payload: { sessionId, toolUseId, agentToolUseId: null, name, input },
  };
}

function toolFinished(
  sessionId: string,
  toolUseId: string,
  output: string,
  structured: Record<string, unknown> | null,
  isError = false,
): DomainEvent {
  return {
    type: 'tool.finished',
    payload: { sessionId, toolUseId, isError, output, truncated: false, structured },
  };
}

function scriptedHistory(sessionId: string, claudeSessionId: string): DomainEvent[] {
  return [
    {
      type: 'session.notice',
      payload: { sessionId, code: 'history_imported', level: 'info', text: '2/2' },
    },
    {
      type: 'message.user',
      payload: {
        sessionId,
        messageId: `${claudeSessionId}-1`,
        requestId: null,
        text: 'Make the release checks run in parallel',
        attachments: [],
      },
    },
    {
      type: 'message.assistant',
      payload: {
        sessionId,
        messageId: `${claudeSessionId}-2`,
        agentToolUseId: null,
        kind: 'text',
        text: 'The four checks now run side by side.',
      },
    },
  ];
}
