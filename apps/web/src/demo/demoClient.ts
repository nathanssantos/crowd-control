import {
  applyToWorkspace,
  emptyWorkspace,
  loopStatus,
  waitingSignature,
  type WorkspaceState,
} from '@crowd-control/core';
import {
  type Account,
  type Attachment,
  type Conversation,
  DEFAULT_ACCOUNT_ID,
  DEFAULT_WORKSPACE_SETTINGS,
  type LoopLedger,
  type DeliveriesSnapshot,
  type LiveFrame,
  type MoveCardBody,
  type MoveCheck,
  type WorkSnapshot,
  type WorkspaceSettings,
  type AttentionResolution,
  attentionResolutionSchema,
  createRequestBodySchema,
  type DomainEvent,
  type EventEnvelope,
  INTERRUPTED_OUTCOME,
  NO_PERMISSION_POLICY,
  type Pending,
  PROTOCOL_VERSION,
  sessionStream,
  WORKSPACE_STREAM,
} from '@crowd-control/protocol';
import type { ApiClient } from '../api/client.ts';
import { ApiError } from '../api/errors.ts';
import { folderNameOf } from '../features/projects/breadcrumb.ts';
import { profileMatching } from '../lib/engine.ts';
import { demoDirectoryListing } from './demoDirectories.ts';
import { createDemoFleet, demoFleetPrelude } from './demoFleet.ts';
import { createDemoPlanning } from './demoPlanning.ts';
import {
  DEMO_CLAUDE_CODE_VERSION,
  DEMO_MODEL,
  type DemoContext,
  demoPrelude,
  demoScript,
  type DemoStep,
  LOJA_SESSION_ID,
  SCREENSHOT_ATTACHMENT_ID,
  LOJA_PROJECT_ID,
} from './demoScript.ts';
import {
  DEMO_ACTIONS,
  DEMO_ADAPTER,
  DEMO_ADAPTER_SCHEMA,
  DEMO_POLICY,
  DEMO_BOARD_RULES,
  DEMO_NEEDS_FIELDS_COLUMN,
  DEMO_SKILLS,
  demoDeletedEntries,
  demoDeliveries,
  demoHours,
  type DemoLoopChange,
  demoLedgersWith,
  demoLoops,
  demoPendings,
  demoSetup,
  demoTimings,
  demoWork,
  demoWorkItem,
} from './demoSources.ts';
import { createDemoSetup } from './demoSetup.ts';
import { placeholderScreenshot } from './placeholderPng.ts';

const DEFAULT_PACE_MS = 450;
const LATENCY_MS = 120;
const DEMO_WEB_BUILD_ID = 'demo';
const NOT_FOUND = 404;
const BAD_REQUEST = 400;
const TITLE_LENGTH = 60;
const BASE64_BYTES_PER_CHARACTER = 3 / 4;
const IMPORT_STEPS = 8;
const COLLECT_STEPS = 4;
const MS_PER_HOUR = 1000 * 60 * 60; // 1 h

function demoConversations(now: number, adopted: Map<string, string>): Conversation[] {
  const conversation = (
    claudeSessionId: string,
    title: string,
    firstPrompt: string,
    hoursAgo: number,
    gitBranch: string | null,
    sizeBytes: number,
  ): Conversation => ({
    claudeSessionId,
    title,
    firstPrompt,
    lastModifiedAt: new Date(now - hoursAgo * MS_PER_HOUR).toISOString(),
    createdAt: new Date(now - (hoursAgo + 5) * MS_PER_HOUR).toISOString(),
    gitBranch,
    sizeBytes,
    recentlyActive: hoursAgo === 0,
    adoptedSessionId: adopted.get(claudeSessionId) ?? null,
  });
  return [
    conversation(
      'conversa-checkout',
      'Ajustar o checkout',
      'Ajusta o resumo do carrinho',
      0,
      'feat/checkout',
      184000,
    ),
    conversation(
      'conversa-frete',
      'Cálculo de frete por região',
      'O frete do Norte sai errado',
      26,
      'fix/frete',
      2400000,
    ),
    conversation(
      'conversa-vitrine',
      'Texto da vitrine',
      'Revisa o texto da vitrine nova',
      190,
      null,
      52000,
    ),
  ];
}

const JSON_INDENT = 2;

function demoAdapterText(values: Record<string, unknown>): string {
  return `${JSON.stringify({ ...DEMO_ADAPTER, ...values }, null, JSON_INDENT)}\n`;
}

export interface DemoOptions {
  paceMs?: number;
}

function sleep(durationMs: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, durationMs));
}

function initialized(sessionId: string, model: string, cwd: string): DomainEvent {
  return {
    type: 'session.initialized',
    payload: {
      sessionId,
      claudeSessionId: `claude-${sessionId}`,
      claudeCodeVersion: DEMO_CLAUDE_CODE_VERSION,
      model,
      effort: null,
      permissionMode: 'default',
      cwd,
      authentication: 'none',
      skills: [],
      slashCommands: [],
      agents: [],
      mcpServers: [],
    },
  };
}

function streamOf(event: DomainEvent): string {
  if (event.type === 'attention.raised') return sessionStream(event.payload.item.sessionId);
  return 'sessionId' in event.payload ? sessionStream(event.payload.sessionId) : WORKSPACE_STREAM;
}

export function createDemoClient({ paceMs = DEFAULT_PACE_MS }: DemoOptions = {}): ApiClient {
  const log: EventEnvelope[] = [];
  const listeners = new Set<(event: EventEnvelope) => void>();
  const liveListeners = new Set<(frame: LiveFrame) => void>();
  const adopted = new Map<string, string>();
  let workSnapshot: WorkSnapshot | null = null;
  let measuredDeliveries: DeliveriesSnapshot | null = null;
  const loopChanges = new Map<string, DemoLoopChange>();
  const demoAdapter = { values: DEMO_ADAPTER, version: 1 };
  const accountsCheckedOnce = new Set<string>();

  function loginCommandOf(account: Account): string {
    return `CLAUDE_CONFIG_DIR=${account.configDirectory ?? ''} claude`;
  }

  function ledgerOf(projectId: string, scope: string): LoopLedger {
    const ledger =
      projectId === LOJA_PROJECT_ID
        ? demoLedgersWith(Date.now(), loopChanges).find((candidate) => candidate.scope === scope)
        : undefined;
    if (!ledger) throw new ApiError(NOT_FOUND, 'not_found', 'Loop não encontrado.');
    return ledger;
  }

  function changeLoop(
    projectId: string,
    scope: string,
    wanted: Partial<DemoLoopChange>,
  ): LoopLedger {
    refuseWhileItRuns(ledgerOf(projectId, scope));
    loopChanges.set(scope, { ...(loopChanges.get(scope) ?? { items: {} }), ...wanted });
    return ledgerOf(projectId, scope);
  }

  function cardMoveCheck(move: MoveCardBody): MoveCheck {
    if (move.to === DEMO_NEEDS_FIELDS_COLUMN) {
      return {
        state: 'refused',
        code: 'said_by_the_skill',
        reason: `para entrar em "${move.to}" falta o campo Notas de teste`,
        status: move.from,
        needsFields: ['Notas de teste'],
      };
    }
    return {
      state: 'allowed',
      status: move.from,
      nextStep: `${move.from} -> ${move.to}`,
      checkedByTheSkill: true,
      assignsToMe: false,
    };
  }

  function refuseWhileItRuns(ledger: LoopLedger): void {
    if (loopStatus(ledger, new Date()).kind !== 'running') return;
    throw new ApiError(BAD_REQUEST, 'loop_running', 'O loop está rodando agora.');
  }
  const resolutions = new Map<string, AttentionResolution>();
  const resolutionWaiters = new Set<() => void>();
  const screenshot = placeholderScreenshot();
  const attachmentUrls = new Map<string, string>([[SCREENSHOT_ATTACHMENT_ID, screenshot.dataUrl]]);
  const startedAt = new Date().toISOString();
  let scriptStopped = false;
  let sequence = 0;

  const context: DemoContext = {
    resolutionOf: (attentionId) => resolutions.get(attentionId) ?? null,
  };

  function nextId(prefix: string): string {
    sequence += 1;
    return `${prefix}-demo-${sequence}`;
  }

  function record(event: DomainEvent): void {
    const envelope: EventEnvelope = {
      ...event,
      id: log.length + 1,
      at: new Date().toISOString(),
      stream: streamOf(event),
    };
    log.push(envelope);
    for (const listener of listeners) listener(envelope);
  }

  function workspace(): WorkspaceState {
    return log.reduce(applyToWorkspace, emptyWorkspace());
  }

  function allResolved(attentionIds: string[]): Promise<void> {
    return new Promise((resolve) => {
      const check = () => {
        if (!scriptStopped && !attentionIds.every((id) => resolutions.has(id))) return;
        resolutionWaiters.delete(check);
        resolve();
      };
      resolutionWaiters.add(check);
      check();
    });
  }

  function wakeWaiters(): void {
    for (const check of [...resolutionWaiters]) check();
  }

  function findPendings(projectId: string): Pending[] {
    const concluded = (pending: Pending) =>
      pending.kind === 'loop_paused' && loopChanges.get(pending.reference)?.status === 'done';
    const pendings =
      projectId === LOJA_PROJECT_ID
        ? demoPendings(projectId).filter((pending) => !concluded(pending))
        : [];
    record({ type: 'pendings.changed', payload: { projectId, pendings } });
    return pendings;
  }

  async function play(steps: DemoStep[]): Promise<void> {
    for (const step of steps) {
      if (step.kind === 'wait') await allResolved(step.attentionIds);
      else await sleep(paceMs);
      if (scriptStopped) return;
      if (step.kind === 'emit') step.events(context).forEach(record);
      if (step.kind === 'live') {
        for (const frame of step.frames) for (const listener of liveListeners) listener(frame);
      }
    }
  }

  async function answerRequest(requestId: string, sessionId: string): Promise<void> {
    const scripted = sessionId === LOJA_SESSION_ID && !scriptStopped;
    const session = workspace().sessions[sessionId];
    const idleBefore = session?.state === 'idle';
    await sleep(paceMs);
    const details = log.findLast(
      (event) => event.type === 'session.initialized' && event.payload.sessionId === sessionId,
    );
    if (session && idleBefore && details?.type === 'session.initialized') {
      record({
        type: 'session.initialized',
        payload: {
          ...details.payload,
          permissionMode: session.permissionMode ?? details.payload.permissionMode,
        },
      });
    }
    record({ type: 'request.state_changed', payload: { requestId, state: 'running' } });
    if (idleBefore) {
      record({ type: 'session.state_changed', payload: { sessionId, state: 'working' } });
    }
    await sleep(paceMs * 3);
    record({
      type: 'message.assistant',
      payload: {
        sessionId,
        messageId: nextId('message'),
        agentToolUseId: null,
        kind: 'text',
        text: 'Recebi o pedido. Esta é uma sessão de demonstração: nada roda de verdade.',
      },
    });
    if (idleBefore && !scripted) {
      record({
        type: 'turn.finished',
        payload: {
          sessionId,
          outcome: 'success',
          isError: false,
          result: '',
          costUsd: 0.03,
          durationMs: paceMs * 4,
          turns: 1,
          inputTokens: 2100,
          outputTokens: 180,
        },
      });
      record({ type: 'session.state_changed', payload: { sessionId, state: 'idle' } });
    }
    record({ type: 'request.state_changed', payload: { requestId, state: 'done' } });
  }

  function saveSettings(patch: Partial<WorkspaceSettings>): WorkspaceSettings {
    const settings = { ...DEFAULT_WORKSPACE_SETTINGS, ...workspace().settings, ...patch };
    record({ type: 'workspace.settings_changed', payload: { settings } });
    return settings;
  }

  const setup = createDemoSetup({
    sleep: (steps) => sleep(paceMs * steps),
    latency: () => sleep(LATENCY_MS),
    nextId,
    saveSettings,
    settings: () => workspace().settings,
    loginCommandOf: (accountId) => {
      const account = workspace().accounts[accountId];
      return account ? loginCommandOf(account) : 'claude';
    },
  });

  demoPrelude(startedAt).forEach(record);
  demoFleetPrelude(Date.now()).forEach(record);
  void play(demoScript(startedAt, screenshot.size));

  const planning = createDemoPlanning({
    log: () => log,
    workspace,
    work: () => (workSnapshot ??= demoWork(Date.now())),
    record,
    wait: sleep,
    paceMs,
  });

  return {
    fleet: createDemoFleet({ record, workspace, nextId, wait: () => sleep(LATENCY_MS) }),
    ...setup,
    ...planning,
    info: async () => {
      await sleep(LATENCY_MS);
      return {
        protocolVersion: PROTOCOL_VERSION,
        claudeCodeVersion: DEMO_CLAUDE_CODE_VERSION,
        lastEventId: log.length,
        webBuildId: DEMO_WEB_BUILD_ID,
      };
    },
    workspace: async () => {
      await sleep(LATENCY_MS);
      return workspace();
    },
    sessionEvents: async (sessionId) => {
      await sleep(LATENCY_MS);
      return log.filter((event) => event.stream === sessionStream(sessionId));
    },
    directories: async (path) => {
      await sleep(LATENCY_MS);
      return demoDirectoryListing(path);
    },
    registerProject: async (body) => {
      await sleep(LATENCY_MS);
      const project = {
        id: nextId('project'),
        name: body.name ?? folderNameOf(body.path),
        path: body.path,
        createdAt: new Date().toISOString(),
      };
      record({ type: 'project.registered', payload: { project } });
      return project;
    },
    addAccount: async (label) => {
      await sleep(LATENCY_MS);
      const id = nextId('account');
      const account: Account = {
        id,
        label,
        configDirectory: `/home/dev/.crowd-control/contas/${id}`,
        enabled: true,
        allowedProjectIds: null,
        identity: null,
      };
      record({ type: 'account.saved', payload: { account } });
      return { account, loginCommand: loginCommandOf(account) };
    },
    updateAccount: async (accountId, body) => {
      await sleep(LATENCY_MS);
      const { accounts } = workspace();
      const current = accounts[accountId];
      if (!current) throw new ApiError(NOT_FOUND, 'not_found', 'Conta não encontrada.');
      const account: Account = { ...current, ...body };
      const stillOn = Object.values({ ...accounts, [accountId]: account }).some(
        (candidate) => candidate.enabled,
      );
      if (!stillOn) {
        throw new ApiError(
          BAD_REQUEST,
          'last_account',
          'Pelo menos uma conta precisa ficar ligada.',
        );
      }
      record({ type: 'account.saved', payload: { account } });
      return account;
    },
    orderAccounts: async (accountIds) => {
      await sleep(LATENCY_MS);
      record({ type: 'accounts.ordered', payload: { accountIds } });
      return workspace().accountOrder;
    },
    checkAccount: async (accountId) => {
      await sleep(LATENCY_MS);
      const current = workspace().accounts[accountId];
      if (!current) throw new ApiError(NOT_FOUND, 'not_found', 'Conta não encontrada.');
      if (current.identity !== null) return { account: current, loginCommand: null };
      if (!accountsCheckedOnce.has(accountId)) {
        accountsCheckedOnce.add(accountId);
        return { account: current, loginCommand: loginCommandOf(current) };
      }
      const account: Account = {
        ...current,
        identity: {
          organization: null,
          plan: 'pro',
          email: 'n•••@casa.example',
          authentication: 'claude.ai',
          checkedAt: new Date().toISOString(),
        },
      };
      record({ type: 'account.saved', payload: { account } });
      return { account, loginCommand: null };
    },
    removeAccount: async (accountId) => {
      await sleep(LATENCY_MS);
      if (accountId === DEFAULT_ACCOUNT_ID) {
        throw new ApiError(BAD_REQUEST, 'machine_account', 'A conta desta máquina não se remove.');
      }
      record({ type: 'account.removed', payload: { accountId } });
    },
    removeProject: async (projectId) => {
      await sleep(LATENCY_MS);
      record({ type: 'project.removed', payload: { projectId } });
    },
    conversations: async () => {
      await sleep(LATENCY_MS);
      return demoConversations(Date.now(), adopted);
    },
    adoptConversation: async (projectId, body) => {
      const conversation = demoConversations(Date.now(), adopted).find(
        (candidate) => candidate.claudeSessionId === body.claudeSessionId,
      );
      if (!conversation) throw new ApiError(NOT_FOUND, 'not_found', 'Conversa não encontrada.');
      await sleep(paceMs * IMPORT_STEPS);
      const sessionId = nextId('session');
      adopted.set(conversation.claudeSessionId, sessionId);
      record({
        type: 'session.started',
        payload: {
          sessionId,
          projectId,
          title: conversation.title,
          main: body.main ?? true,
          startedAt: new Date().toISOString(),
          claudeSessionId: conversation.claudeSessionId,
          forkOnResume: body.mode === 'fork',
        },
      });
      record({
        type: 'session.notice',
        payload: { sessionId, code: 'history_imported', level: 'info', text: '300/650' },
      });
      record({
        type: 'message.user',
        payload: {
          sessionId,
          messageId: nextId('message'),
          requestId: null,
          text: conversation.firstPrompt,
          attachments: [],
        },
      });
      record({
        type: 'message.assistant',
        payload: {
          sessionId,
          messageId: nextId('message'),
          agentToolUseId: null,
          kind: 'text',
          text: 'Esta é a última resposta da conversa importada.',
        },
      });
      return { sessionId };
    },
    loops: async (projectId) => {
      await sleep(LATENCY_MS);
      const now = Date.now();
      return projectId === LOJA_PROJECT_ID
        ? demoLoops(demoLedgersWith(now, loopChanges), now)
        : { available: false, loops: [], unreadable: [] };
    },
    loop: async (projectId, scope) => {
      await sleep(LATENCY_MS);
      return ledgerOf(projectId, scope);
    },
    markLoopItem: async (projectId, scope, itemNumber, state) => {
      await sleep(LATENCY_MS);
      refuseWhileItRuns(ledgerOf(projectId, scope));
      const change = loopChanges.get(scope) ?? { items: {} };
      loopChanges.set(scope, { ...change, items: { ...change.items, [itemNumber]: state } });
      return ledgerOf(projectId, scope);
    },
    setLoopStatus: async (projectId, scope, status) => {
      await sleep(LATENCY_MS);
      const changed = changeLoop(projectId, scope, { status, running: false });
      if (workspace().pendings[projectId] !== undefined) findPendings(projectId);
      return changed;
    },
    pauseLoop: async (projectId, scope, question) => {
      await sleep(LATENCY_MS);
      return changeLoop(projectId, scope, { status: 'paused', running: false, question });
    },
    resumeLoop: async (projectId, scope) => {
      await sleep(LATENCY_MS);
      return changeLoop(projectId, scope, { running: true });
    },
    setLoopMode: async (projectId, scope, mode) => {
      await sleep(LATENCY_MS);
      return changeLoop(projectId, scope, { mode });
    },
    timings: async (projectId) => {
      await sleep(LATENCY_MS);
      return projectId === LOJA_PROJECT_ID ? demoTimings(Date.now()) : {};
    },
    skills: async (projectId) => {
      await sleep(LATENCY_MS);
      return projectId === LOJA_PROJECT_ID
        ? DEMO_SKILLS
        : DEMO_SKILLS.filter((skill) => skill.source === 'personal');
    },
    work: async (projectId) => {
      await sleep(LATENCY_MS);
      return projectId === LOJA_PROJECT_ID
        ? { available: true, snapshot: workSnapshot }
        : { available: false, snapshot: null };
    },
    refreshWork: async (projectId) => {
      await sleep(paceMs * COLLECT_STEPS);
      if (projectId !== LOJA_PROJECT_ID) return { available: false, snapshot: null };
      workSnapshot = demoWork(Date.now());
      return { available: true, snapshot: workSnapshot };
    },
    boardRules: async (projectId) => {
      await sleep(LATENCY_MS);
      return projectId === LOJA_PROJECT_ID
        ? { available: true, rules: DEMO_BOARD_RULES }
        : { available: false, rules: null };
    },
    adapter: async (projectId) => {
      await sleep(LATENCY_MS);
      const known = projectId === LOJA_PROJECT_ID;
      return {
        file: '.claude/projeto.json',
        schema: known ? DEMO_ADAPTER_SCHEMA : null,
        schemaPath: known ? '.claude/skills/setup-project/projeto.schema.json' : null,
        current: known ? demoAdapter.values : null,
        version: known ? String(demoAdapter.version) : null,
        problems: [],
      };
    },
    previewAdapter: async (_projectId, values) => {
      await sleep(LATENCY_MS);
      return { text: demoAdapterText(values), keptKeys: ['review'], invalid: [] };
    },
    writeAdapter: async (_projectId, { values }) => {
      await sleep(LATENCY_MS);
      demoAdapter.values = { ...demoAdapter.values, ...values };
      demoAdapter.version += 1;
      return { text: demoAdapterText(values), version: String(demoAdapter.version) };
    },
    permissionPolicy: async (projectId) => {
      await sleep(LATENCY_MS);
      return projectId === LOJA_PROJECT_ID ? DEMO_POLICY : NO_PERMISSION_POLICY;
    },
    workActions: async (projectId) => {
      await sleep(LATENCY_MS);
      return projectId === LOJA_PROJECT_ID
        ? DEMO_ACTIONS
        : { declared: false, actions: [], problems: [] };
    },
    workItem: async (_projectId, key) => {
      await sleep(LATENCY_MS);
      workSnapshot ??= demoWork(Date.now());
      const item = demoWorkItem(workSnapshot, key, Date.now());
      if (!item) throw new ApiError(NOT_FOUND, 'not_found', 'Card não encontrado.');
      return item;
    },
    workItemHours: async (_projectId, key) => {
      await sleep(paceMs);
      return demoHours(key, Date.now(), demoDeletedEntries(log));
    },
    checkCardMove: async (_projectId, _key, move) => {
      await sleep(paceMs);
      return cardMoveCheck(move);
    },
    moveCard: async (_projectId, key, move) => {
      await sleep(paceMs);
      const check = cardMoveCheck(move);
      if (check.state === 'refused') return check;
      workSnapshot ??= demoWork(Date.now());
      workSnapshot = {
        ...workSnapshot,
        items: workSnapshot.items.map((item) =>
          item.key === key ? { ...item, status: move.to } : item,
        ),
      };
      return { state: 'moved', status: move.to, steps: [`${move.from} -> ${move.to}`] };
    },
    deliveries: async (projectId) => {
      await sleep(LATENCY_MS);
      return projectId === LOJA_PROJECT_ID
        ? { available: true, snapshot: measuredDeliveries }
        : { available: false, snapshot: null };
    },
    measureDeliveries: async (projectId) => {
      await sleep(paceMs * COLLECT_STEPS);
      if (projectId !== LOJA_PROJECT_ID) return { available: false, snapshot: null };
      measuredDeliveries = demoDeliveries(Date.now());
      return { available: true, snapshot: measuredDeliveries };
    },
    checkSetup: async (projectId) => {
      await sleep(paceMs * COLLECT_STEPS);
      return projectId === LOJA_PROJECT_ID
        ? demoSetup(Date.now())
        : { available: false, report: null };
    },
    checkPendings: async (projectId) => {
      await sleep(paceMs * COLLECT_STEPS);
      return findPendings(projectId);
    },
    dismissWaiting: async (key) => {
      await sleep(LATENCY_MS);
      const signature = waitingSignature(workspace(), key);
      if (signature === null) {
        throw new ApiError(NOT_FOUND, 'not_found', 'Pendência não encontrada.');
      }
      record({ type: 'waiting.dismissed', payload: { key, signature } });
    },
    restoreWaiting: async (key) => {
      await sleep(LATENCY_MS);
      record({ type: 'waiting.restored', payload: { key } });
    },
    updateSettings: async (body) => {
      await sleep(LATENCY_MS);
      const state = workspace();
      const settings = saveSettings(body);
      if (body.defaultPermissionMode !== undefined) {
        for (const sessionId of Object.keys(state.sessions)) {
          record({
            type: 'session.permission_mode_changed',
            payload: { sessionId, mode: body.defaultPermissionMode },
          });
        }
      }
      return settings;
    },
    testAlert: async () => {
      await sleep(LATENCY_MS);
    },
    createRequest: async (body) => {
      await sleep(LATENCY_MS);
      const {
        projectId,
        text,
        target,
        profile,
        model,
        effort,
        attachments: uploads,
      } = createRequestBodySchema.parse(body);
      const project = workspace().projects[projectId];
      if (!project) throw new ApiError(NOT_FOUND, 'not_found', 'Projeto não encontrado.');
      const existingSessionId =
        target.kind === 'session'
          ? target.sessionId
          : target.kind === 'main'
            ? project.mainSessionId
            : null;
      const sessionId = existingSessionId ?? nextId('session');
      const requestId = nextId('request');
      const createdAt = new Date().toISOString();
      const attachments: Attachment[] = uploads.map((upload) => {
        const id = nextId('attachment');
        attachmentUrls.set(id, `data:${upload.mediaType};base64,${upload.dataBase64}`);
        return {
          id,
          name: upload.name,
          mediaType: upload.mediaType,
          size: Math.floor(upload.dataBase64.length * BASE64_BYTES_PER_CHARACTER),
        };
      });
      record({
        type: 'request.created',
        payload: { request: { id: requestId, projectId, sessionId, text, attachments, createdAt } },
      });
      if (existingSessionId === null) {
        record({
          type: 'session.started',
          payload: {
            sessionId,
            projectId,
            title: text.trim().slice(0, TITLE_LENGTH) || project.name,
            main: target.kind === 'main',
            startedAt: createdAt,
          },
        });
        record(initialized(sessionId, DEMO_MODEL, project.path));
      }
      if (profile !== undefined) {
        record({
          type: 'session.engine_chosen',
          payload: { sessionId, profile, ...workspace().settings.profiles[profile] },
        });
      } else if (model !== undefined || effort !== undefined) {
        const { settings, sessions } = workspace();
        const fallback = settings.profiles[settings.defaultProfile];
        const chosen = {
          model: model ?? sessions[sessionId]?.chosenModel ?? fallback.model,
          effort: effort ?? sessions[sessionId]?.chosenEffort ?? fallback.effort,
        };
        record({
          type: 'session.engine_chosen',
          payload: {
            sessionId,
            profile: profileMatching(settings.profiles, chosen) ?? 'custom',
            ...chosen,
          },
        });
      }
      record({
        type: 'message.user',
        payload: { sessionId, messageId: nextId('message'), requestId, text, attachments },
      });
      void answerRequest(requestId, sessionId);
      return { requestId, sessionId };
    },
    interruptSession: async (sessionId) => {
      await sleep(LATENCY_MS);
      const state = workspace();
      if (sessionId === LOJA_SESSION_ID) scriptStopped = true;
      for (const item of Object.values(state.attention)) {
        if (item.sessionId !== sessionId) continue;
        record({
          type: 'attention.resolved',
          payload: { attentionId: item.id, sessionId, resolution: null, reason: 'aborted' },
        });
      }
      record({
        type: 'turn.finished',
        payload: {
          sessionId,
          outcome: INTERRUPTED_OUTCOME,
          isError: false,
          result: '',
          costUsd: 0.05,
          durationMs: paceMs * 20,
          turns: 1,
          inputTokens: 4200,
          outputTokens: 310,
        },
      });
      record({ type: 'session.state_changed', payload: { sessionId, state: 'idle' } });
      for (const request of Object.values(state.requests)) {
        if (request.sessionId !== sessionId || ['done', 'failed'].includes(request.state)) continue;
        record({
          type: 'request.state_changed',
          payload: { requestId: request.id, state: 'cancelled' },
        });
      }
      wakeWaiters();
    },
    setPermissionMode: async (sessionId, mode) => {
      await sleep(LATENCY_MS);
      record({ type: 'session.permission_mode_changed', payload: { sessionId, mode } });
    },
    resolveAttention: async (attentionId, body) => {
      await sleep(LATENCY_MS);
      const item = workspace().attention[attentionId];
      if (!item) throw new ApiError(NOT_FOUND, 'not_found', 'Pendência não encontrada.');
      const resolution = attentionResolutionSchema.parse(body);
      resolutions.set(attentionId, resolution);
      record({
        type: 'attention.resolved',
        payload: { attentionId, sessionId: item.sessionId, resolution, reason: 'answered' },
      });
      wakeWaiters();
    },
    attachmentUrl: (attachmentId) => attachmentUrls.get(attachmentId) ?? screenshot.dataUrl,
    openEvents: (after, handlers) => {
      let open = true;
      const listener = (event: EventEnvelope) => {
        if (open) handlers.onEvent(event);
      };
      const replay = setTimeout(() => {
        handlers.onOpen();
        log.filter((event) => event.id > after).forEach(handlers.onEvent);
        listeners.add(listener);
        liveListeners.add(handlers.onLive);
      }, 0);
      return {
        close: () => {
          open = false;
          clearTimeout(replay);
          listeners.delete(listener);
          liveListeners.delete(handlers.onLive);
        },
      };
    },
  };
}
