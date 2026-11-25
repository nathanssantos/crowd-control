import { basename } from 'node:path';
import type {
  AgentRuntime,
  PermissionRequest,
  RuntimeSession,
  RuntimeUsageWindow,
} from '@crowd-control/agent-runtime';
import {
  applyToTranscript,
  applyToWorkspace,
  availabilityOf,
  emptyTranscript,
  emptyWorkspace,
  identityOf,
  LIMIT_REACHED,
  pickAccountFor,
  type ProjectView,
  type Timings,
  timingsOf,
  waitingSignature,
  workToRelaunch,
  type Deliverable,
  type SessionSummary,
  type TranscriptState,
  type WorkspaceState,
} from '@crowd-control/core';
import {
  type Account,
  type AccountResponse,
  type AccountSwitchReason,
  type AttentionItem,
  type AttentionResolution,
  type CardMoved,
  type Conversation,
  type CreateRequestResponse,
  DEFAULT_ACCOUNT,
  DEFAULT_ACCOUNT_ID,
  DEFAULT_ACCOUNT_SWITCHING,
  type DomainEvent,
  type EffortLevel,
  type EngineChoice,
  type EngineProfileName,
  type EventEnvelope,
  type FinishedLoop,
  type EventPayload,
  INTERRUPTED_OUTCOME,
  type LiveFrame,
  type MessagePriority,
  type Pending,
  type PermissionMode,
  NO_PERMISSION_POLICY,
  permissionModeSchema,
  type PermissionPolicy,
  type Project,
  type RequestState,
  type RequestTarget,
  type SessionProfile,
  sessionStream,
  type SessionState,
  type SetEngineBody,
  type SettingsBody,
  type UpdateAccountBody,
  USAGE_LIMIT_OUTCOME,
  type WorkspaceSettings,
} from '@crowd-control/protocol';
import { type AccountFolders, maskedEmail, withEmailsMasked } from './account-folders.ts';
import {
  measuredTimesInstructions,
  panelInstructions,
  reopenedInstructions,
} from './panel-instructions.ts';
import {
  ALERT_TITLE,
  type AlertReason,
  type Alerter,
  alertFor,
  MINIMUM_TURN_TO_ALERT_MS,
  reasonOfAttention,
} from './alerter.ts';
import type { StoredAttachment } from './attachments.ts';
import { isDirectory } from './directories.ts';
import { readPermissionPolicy } from './project-config.ts';
import type { EventStore } from './event-store.ts';

export class NotFound extends Error {}
export class Refused extends Error {}

const SESSION_TITLE_LENGTH = 60;

const QUESTION_TOOL = 'AskUserQuestion';
const RECENTLY_ACTIVE_MS = 1000 * 60 * 2; // 2 min
const HISTORY_LIMIT = 300;
const DEFAULT_PERMISSION_MODE: PermissionMode = 'default';
const BUSY_STATES: readonly SessionState[] = ['working', 'waiting'];
const OPEN_REQUEST_STATES: readonly RequestState[] = ['queued', 'running', 'waiting'];
const PROFILE_NAMES: readonly EngineProfileName[] = ['complex', 'simple'];
const CONTINUE_AFTER_LIMIT =
  'The previous turn stopped because the account in use reached its usage limit. The panel moved this session to another account. Continue from where you stopped. If nothing was left to do, say so in one line.';

interface AccountLeft {
  reason: AccountSwitchReason;
  limitType: string | null;
  resetsAt: string | null;
}

interface PendingAttention {
  item: AttentionItem;
  runtimeRequestId: string;
  resolve(resolution: AttentionResolution): void;
}

interface LiveSession {
  runtime: RuntimeSession;
  reportsOwnState: boolean;
  interruptRequested: boolean;
  appliedEngine: EngineChoice;
  accountId: string;
  limitReachedInTurn: boolean;
}

export interface NewRequest {
  projectId: string;
  text: string;
  target: RequestTarget;
  priority: MessagePriority;
  profile?: EngineProfileName | undefined;
  effort?: EffortLevel | undefined;
  model?: string | undefined;
  attachments: StoredAttachment[];
}

export interface SessionManagerDependencies {
  store: EventStore;
  runtime: AgentRuntime;
  alerter: Alerter;
  accountFolders: AccountFolders;
  publishLive(frame: LiveFrame): void;
  flushLive(): void;
  newId(): string;
  now(): Date;
}

export class SessionManager {
  private workspace: WorkspaceState = emptyWorkspace();
  private readonly transcripts = new Map<string, TranscriptState>();
  private readonly live = new Map<string, LiveSession>();
  private readonly pending = new Map<string, PendingAttention>();
  private readonly requestOfMessage = new Map<string, string>();
  private shutDown = false;

  constructor(private readonly dependencies: SessionManagerDependencies) {
    for (const event of dependencies.store.readAfter(0)) this.remember(event);
    this.closeWhatThePreviousRunLeftOpen();
  }

  snapshot(): WorkspaceState {
    return this.workspace;
  }

  claudeCodeVersion(): string | null {
    const versions = [...this.transcripts.values()].flatMap((transcript) =>
      transcript.details ? [transcript.details.claudeCodeVersion] : [],
    );
    return versions.at(-1) ?? null;
  }

  registerProject(path: string, name: string | undefined): Project {
    if (!isDirectory(path)) throw new Refused(`not a directory: ${path}`);
    const existing = Object.values(this.workspace.projects).find(
      (project) => project.path === path,
    );
    if (existing) return existing;
    const project: Project = {
      id: this.dependencies.newId(),
      name: name?.trim() || basename(path),
      path,
      createdAt: this.dependencies.now().toISOString(),
    };
    this.emit({ type: 'project.registered', payload: { project } });
    return project;
  }

  updateSettings(patch: SettingsBody): WorkspaceSettings {
    const before = this.workspace.settings;
    const settings: WorkspaceSettings = { ...before, ...patch };
    this.emit({ type: 'workspace.settings_changed', payload: { settings } });
    if (settings.defaultPermissionMode !== before.defaultPermissionMode) {
      for (const session of Object.values(this.workspace.sessions)) {
        if (this.policyOf(session.projectId).initialMode !== null) continue;
        void this.setPermissionMode(session.id, settings.defaultPermissionMode);
      }
    }
    for (const session of Object.values(this.workspace.sessions)) {
      if (session.profile === null || session.profile === 'custom') continue;
      this.chooseEngine(session, session.profile, settings.profiles[session.profile]);
      void this.applyEngine(session.id);
    }
    return settings;
  }

  async setEngine(sessionId: string, body: SetEngineBody): Promise<void> {
    const session = this.workspace.sessions[sessionId];
    if (!session) throw new NotFound(`session ${sessionId}`);
    if ('profile' in body) {
      this.chooseEngine(session, body.profile, this.workspace.settings.profiles[body.profile]);
    } else {
      this.chooseEngine(session, 'custom', body);
    }
    await this.applyEngine(sessionId);
  }

  testAlert(): void {
    this.dependencies.alerter.alert(alertFor(ALERT_TITLE, 'test'));
  }

  addAccount(label: string): AccountResponse {
    const id = this.dependencies.newId();
    const configDirectory = this.dependencies.accountFolders.create(id);
    const account: Account = {
      id,
      label,
      configDirectory,
      enabled: true,
      allowedProjectIds: null,
      identity: null,
    };
    this.emit({ type: 'account.saved', payload: { account } });
    return {
      account,
      loginCommand: this.dependencies.accountFolders.loginCommand(configDirectory),
    };
  }

  updateAccount(accountId: string, patch: UpdateAccountBody): Account {
    const before = this.requireAccount(accountId);
    const account: Account = {
      ...before,
      label: patch.label ?? before.label,
      enabled: patch.enabled ?? before.enabled,
      allowedProjectIds:
        patch.allowedProjectIds === undefined ? before.allowedProjectIds : patch.allowedProjectIds,
    };
    const othersEnabled = Object.values(this.workspace.accounts).some(
      (other) => other.id !== accountId && other.enabled,
    );
    if (!account.enabled && !othersEnabled) {
      throw new Refused('at least one account has to stay enabled');
    }
    this.emit({ type: 'account.saved', payload: { account } });
    return account;
  }

  removeAccount(accountId: string): void {
    const account = this.requireAccount(accountId);
    if (accountId === DEFAULT_ACCOUNT_ID) {
      throw new Refused('the account of this machine cannot be removed');
    }
    const sessionsOnIt = [...this.live.entries()].filter(
      ([, live]) => live.accountId === accountId,
    );
    const working = sessionsOnIt.some(([sessionId]) => this.isBusy(sessionId));
    if (working) throw new Refused('a session is working on this account');
    for (const [sessionId, live] of sessionsOnIt) this.retire(sessionId, live);
    this.emit({ type: 'account.removed', payload: { accountId } });
    if (account.configDirectory) this.dependencies.accountFolders.remove(account.configDirectory);
  }

  orderAccounts(accountIds: string[]): string[] {
    this.emit({ type: 'accounts.ordered', payload: { accountIds } });
    return this.workspace.accountOrder;
  }

  async checkAccount(accountId: string): Promise<AccountResponse> {
    const before = this.requireAccount(accountId);
    const { account: found, usage } = await this.dependencies.runtime.inspectAccount(
      before.configDirectory,
    );
    const current = this.workspace.accounts[accountId];
    if (!current) throw new NotFound(`account ${accountId}`);
    const who = found
      ? {
          organization: withEmailsMasked(found.organization),
          plan: found.plan,
          email: maskedEmail(found.email),
          authentication: found.authentication,
        }
      : null;
    const account: Account = {
      ...current,
      identity: who ? { ...who, checkedAt: this.dependencies.now().toISOString() } : null,
    };
    if (!sameIdentity(current.identity, who)) {
      this.emit({ type: 'account.saved', payload: { account } });
    }
    if (usage && !this.sameUsage(accountId, usage.windows)) {
      this.emit({ type: 'account.usage_read', payload: { accountId, windows: usage.windows } });
    }
    return {
      account: this.workspace.accounts[accountId] ?? account,
      loginCommand: account.configDirectory
        ? this.dependencies.accountFolders.loginCommand(account.configDirectory)
        : null,
    };
  }

  async refreshAccounts(): Promise<void> {
    for (const account of Object.values(this.workspace.accounts)) {
      if (!account.enabled) continue;
      await this.checkAccount(account.id).catch(() => undefined);
    }
  }

  private sameUsage(accountId: string, windows: RuntimeUsageWindow[]): boolean {
    const known = this.workspace.limits[accountId] ?? {};
    return windows.every((window) => {
      const earlier = known[window.limitType];
      return earlier?.utilization === window.utilization && earlier.resetsAt === window.resetsAt;
    });
  }

  recordPendings(projectId: string, pendings: Pending[]): void {
    const project = this.requireProject(projectId);
    const before = this.workspace.pendings[projectId] ?? [];
    if (JSON.stringify(before) === JSON.stringify(pendings)) return;
    this.emit({ type: 'pendings.changed', payload: { projectId, pendings } });
    const known = new Set(before.map((pending) => pending.id));
    const hasNews = pendings.some((pending) => !pending.stale && !known.has(pending.id));
    if (hasNews && this.workspace.settings.alertsEnabled) {
      this.dependencies.alerter.alert(alertFor(project.name, 'source'));
    }
  }

  dismissWaiting(key: string): void {
    const signature = waitingSignature(this.workspace, key);
    if (signature === null) throw new NotFound(`waiting item ${key}`);
    this.emit({ type: 'waiting.dismissed', payload: { key, signature } });
  }

  restoreWaiting(key: string): void {
    if (this.workspace.dismissed[key] === undefined) throw new NotFound(`waiting item ${key}`);
    this.emit({ type: 'waiting.restored', payload: { key } });
  }

  projectPath(projectId: string): string {
    return this.requireProject(projectId).path;
  }

  deliverablesOf(sessionIds: string[]): { sessionId: string; deliverables: Deliverable[] }[] {
    return sessionIds.map((sessionId) => ({
      sessionId,
      deliverables: this.transcripts.get(sessionId)?.deliverables ?? [],
    }));
  }

  recordCardMoved(moved: CardMoved): void {
    this.requireProject(moved.projectId);
    this.emit({ type: 'board.card_moved', payload: moved });
  }

  projectOfSession(sessionId: string): { id: string; path: string } | null {
    const session = this.workspace.sessions[sessionId];
    const project = session ? this.workspace.projects[session.projectId] : undefined;
    return project ? { id: project.id, path: project.path } : null;
  }

  loopFinishRecorded(
    projectId: string,
    scope: string,
    endedAt: string | null,
  ): { sessionId: string; reportUrl: string | null } | null {
    for (const [sessionId, transcript] of this.transcripts) {
      const card = transcript.items.findLast(
        (item) =>
          item.kind === 'loop_finished' &&
          item.loop.projectId === projectId &&
          item.loop.scope === scope &&
          item.loop.endedAt === endedAt,
      );
      if (card?.kind === 'loop_finished') return { sessionId, reportUrl: card.loop.reportUrl };
    }
    return null;
  }

  recordLoopFinished(sessionId: string, loop: FinishedLoop): void {
    if (!this.workspace.sessions[sessionId]) return;
    this.emit({ type: 'loop.finished', payload: { sessionId, loop } });
  }

  handedOverFile(toolUseId: string): { projectPath: string; path: string } | null {
    for (const [sessionId, transcript] of this.transcripts) {
      const delivered = transcript.deliverables.find(
        (deliverable) =>
          deliverable.path !== null &&
          (deliverable.toolUseId === toolUseId || deliverable.id === toolUseId),
      );
      const session = this.workspace.sessions[sessionId];
      const project = session ? this.workspace.projects[session.projectId] : undefined;
      if (delivered?.path && project) return { projectPath: project.path, path: delivered.path };
    }
    return null;
  }

  async listConversations(projectId: string): Promise<Conversation[]> {
    const project = this.requireProject(projectId);
    const now = this.dependencies.now().getTime();
    const adopted = new Map(
      Object.values(this.workspace.sessions).flatMap((session) =>
        session.claudeSessionId ? [[session.claudeSessionId, session.id] as const] : [],
      ),
    );
    const conversations = await this.dependencies.runtime.listConversations(project.path);
    return conversations.map((conversation) => ({
      ...conversation,
      recentlyActive: now - Date.parse(conversation.lastModifiedAt) < RECENTLY_ACTIVE_MS,
      adoptedSessionId: adopted.get(conversation.claudeSessionId) ?? null,
    }));
  }

  async adoptConversation(
    projectId: string,
    claudeSessionId: string,
    mode: 'continue' | 'fork',
    main: boolean,
  ): Promise<string> {
    const project = this.requireProject(projectId);
    const conversation = (await this.listConversations(projectId)).find(
      (candidate) => candidate.claudeSessionId === claudeSessionId,
    );
    if (!conversation) throw new NotFound(`conversation ${claudeSessionId}`);
    if (mode === 'continue' && conversation.adoptedSessionId) return conversation.adoptedSessionId;
    const sessionId = this.dependencies.newId();
    this.emit({
      type: 'session.started',
      payload: {
        sessionId,
        projectId: project.id,
        title: conversation.title || project.name,
        main,
        startedAt: this.dependencies.now().toISOString(),
        claudeSessionId,
        forkOnResume: mode === 'fork',
      },
    });
    const history = await this.dependencies.runtime.readHistory({
      sessionId,
      directory: project.path,
      claudeSessionId,
      limit: HISTORY_LIMIT,
    });
    for (const event of history) this.emit(event);
    return sessionId;
  }

  removeProject(projectId: string): void {
    if (!this.workspace.projects[projectId]) throw new NotFound(`project ${projectId}`);
    const sessionsOfProject = Object.values(this.workspace.sessions).filter(
      (session) => session.projectId === projectId,
    );
    for (const session of sessionsOfProject) this.live.get(session.id)?.runtime.close();
    this.emit({ type: 'project.removed', payload: { projectId } });
  }

  createRequest(request: NewRequest): CreateRequestResponse {
    const project = this.requireProject(request.projectId);
    if (request.text.trim().length === 0 && request.attachments.length === 0) {
      throw new Refused('a request needs a text or an attachment');
    }
    const session = this.withEngineFor(this.sessionFor(project, request), request.profile, {
      effort: request.effort,
      model: request.model,
    });
    const live = this.liveSessionOf(session, project);
    const requestId = this.dependencies.newId();
    const attachments = request.attachments.map(
      ({ dataBase64: _data, ...attachment }) => attachment,
    );
    this.emit({
      type: 'request.created',
      payload: {
        request: {
          id: requestId,
          projectId: project.id,
          sessionId: session.id,
          text: request.text,
          attachments,
          createdAt: this.dependencies.now().toISOString(),
        },
      },
    });
    const messageId = this.dependencies.newId();
    this.requestOfMessage.set(messageId, requestId);
    this.emit({
      type: 'message.user',
      payload: {
        sessionId: session.id,
        messageId,
        requestId,
        text: request.text,
        attachments,
      },
    });
    const deliver = () => {
      live.runtime.send({
        messageId,
        text: request.text,
        images: request.attachments.map(({ mediaType, dataBase64 }) => ({ mediaType, dataBase64 })),
        priority: request.priority,
      });
    };
    if (sameEngine(live.appliedEngine, this.engineOf(session))) deliver();
    else void this.applyEngine(session.id).then(deliver, deliver);
    this.emit({ type: 'request.state_changed', payload: { requestId, state: 'running' } });
    this.setSessionState(session.id, 'working');
    return { requestId, sessionId: session.id };
  }

  resolveAttention(attentionId: string, resolution: AttentionResolution): void {
    const pending = this.pending.get(attentionId);
    if (!pending) throw new NotFound(`attention ${attentionId}`);
    this.closeAttention(pending, resolution, 'answered');
    this.setRequestsOf(pending.item.sessionId, ['waiting'], 'running');
  }

  async interrupt(sessionId: string): Promise<void> {
    const session = this.workspace.sessions[sessionId];
    if (!session) throw new NotFound(`session ${sessionId}`);
    const live = this.live.get(sessionId);
    if (!live || !BUSY_STATES.includes(session.state)) return;
    live.interruptRequested = true;
    await live.runtime.interrupt();
  }

  async setPermissionMode(sessionId: string, mode: PermissionMode): Promise<void> {
    if (!this.workspace.sessions[sessionId]) throw new NotFound(`session ${sessionId}`);
    const live = this.live.get(sessionId);
    const inEffect = live ? await live.runtime.setPermissionMode(mode) : mode;
    this.emit({
      type: 'session.permission_mode_changed',
      payload: { sessionId, mode: inEffect },
    });
    if (inEffect === mode) return;
    this.emit({
      type: 'session.notice',
      payload: { sessionId, code: 'mode_not_applied', level: 'warning', text: mode },
    });
  }

  shutdown(): void {
    const sessions = [...this.live.entries()];
    for (const [sessionId, live] of sessions) {
      live.runtime.close();
      this.runtimeClosed(sessionId);
    }
    this.shutDown = true;
  }

  private sessionFor(project: Project, request: NewRequest): SessionSummary {
    const { target } = request;
    if (target.kind === 'session') {
      const session = this.workspace.sessions[target.sessionId];
      if (session?.projectId !== project.id) throw new NotFound(`session ${target.sessionId}`);
      return session;
    }
    const mainSessionId = this.workspace.projects[project.id]?.mainSessionId;
    const main = mainSessionId ? this.workspace.sessions[mainSessionId] : undefined;
    if (target.kind === 'main' && main) return main;
    const sessionId = this.dependencies.newId();
    this.emit({
      type: 'session.started',
      payload: {
        sessionId,
        projectId: project.id,
        title: target.kind === 'main' ? project.name : titleFrom(request.text, project.name),
        main: target.kind === 'main',
        startedAt: this.dependencies.now().toISOString(),
      },
    });
    const { initialMode } = this.policyOf(project.id);
    if (initialMode !== null) {
      this.emit({
        type: 'session.permission_mode_changed',
        payload: { sessionId, mode: initialMode },
      });
    }
    const started = this.workspace.sessions[sessionId];
    if (!started) throw new Error(`session ${sessionId} was not recorded`);
    return started;
  }

  private liveSessionOf(session: SessionSummary, project: Project): LiveSession {
    const account = this.accountFor(session);
    const existing = this.live.get(session.id);
    if (existing) {
      const mayMove = existing.accountId !== account.id && !this.isBusy(session.id);
      if (!mayMove) return existing;
      this.retire(session.id, existing);
    }
    this.recordAccount(session, account);
    const current: { live: LiveSession | null } = { live: null };
    const stillTheLiveOne = () => !current.live || this.live.get(session.id) === current.live;
    const mode = permissionModeSchema.safeParse(
      session.permissionMode ?? this.workspace.settings.defaultPermissionMode,
    );
    const engine = this.engineOf(session);
    const live: LiveSession = {
      reportsOwnState: false,
      interruptRequested: false,
      appliedEngine: engine,
      accountId: account.id,
      limitReachedInTurn: false,
      runtime: this.dependencies.runtime.startSession({
        sessionId: session.id,
        cwd: project.path,
        permissionMode: mode.success ? mode.data : DEFAULT_PERMISSION_MODE,
        deniedRules: this.policyOf(project.id).deny,
        resumeClaudeSessionId: session.claudeSessionId,
        forkConversation: session.forkOnResume,
        model: engine.model,
        effort: engine.effort,
        instructions: this.instructionsFor(session),
        configDirectory: account.configDirectory,
        costSoFarUsd: session.costUsd,
        handlers: {
          onEvent: (event) => {
            if (stillTheLiveOne()) this.fromRuntime(session.id, event);
          },
          onLive: (frame) => {
            if (!this.shutDown && stillTheLiveOne()) this.dependencies.publishLive(frame);
          },
          onPermissionRequest: (request) =>
            stillTheLiveOne()
              ? this.raiseAttention(session, request)
              : Promise.resolve({ decision: 'deny', message: '' }),
          onPermissionAborted: (runtimeRequestId) => {
            this.abortAttention(session.id, runtimeRequestId);
          },
          onClosed: () => {
            if (current.live && this.live.get(session.id) === current.live) {
              this.runtimeClosed(session.id);
            }
          },
        },
      }),
    };
    current.live = live;
    this.live.set(session.id, live);
    if (session.claudeSessionId !== null) {
      this.emit({ type: 'session.reopened', payload: { sessionId: session.id } });
    }
    return live;
  }

  permissionPolicyOf(projectId: string): PermissionPolicy {
    this.requireProject(projectId);
    return this.policyOf(projectId);
  }

  private policyOf(projectId: string): PermissionPolicy {
    const project = this.workspace.projects[projectId];
    return project ? readPermissionPolicy(project.path) : NO_PERMISSION_POLICY;
  }

  timingsOf(projectId: string): Timings {
    this.requireProject(projectId);
    const ofTheProject = [...this.transcripts].flatMap(([sessionId, transcript]) =>
      this.workspace.sessions[sessionId]?.projectId === projectId ? [transcript] : [],
    );
    return timingsOf(ofTheProject);
  }

  private instructionsFor(session: SessionSummary): string {
    const measured = measuredTimesInstructions(this.timingsOf(session.projectId));
    const forEverySession = [
      panelInstructions(this.workspace.settings.profiles),
      ...(measured === null ? [] : [measured]),
    ].join('\n\n');
    if (session.claudeSessionId === null) return forEverySession;
    const transcript = this.transcripts.get(session.id) ?? emptyTranscript(session.id);
    return [forEverySession, reopenedInstructions(workToRelaunch(transcript))].join('\n\n');
  }

  private requireAccount(accountId: string): Account {
    const account = this.workspace.accounts[accountId];
    if (!account) throw new NotFound(`account ${accountId}`);
    return account;
  }

  private isBusy(sessionId: string): boolean {
    const state = this.workspace.sessions[sessionId]?.state;
    return state !== undefined && BUSY_STATES.includes(state);
  }

  private mayRun(account: Account | undefined, projectId: string): account is Account {
    return (
      account?.enabled === true &&
      (account.allowedProjectIds === null || account.allowedProjectIds.includes(projectId))
    );
  }

  private accountFor(session: SessionSummary): Account {
    const { automatic } = this.workspace.settings.accountSwitching ?? DEFAULT_ACCOUNT_SWITCHING;
    const current = session.accountId ? this.workspace.accounts[session.accountId] : undefined;
    if (!automatic && this.mayRun(current, session.projectId)) return current;
    const pick = pickAccountFor(this.workspace, session.projectId, this.dependencies.now());
    const picked = pick ? this.workspace.accounts[pick.accountId] : undefined;
    if (picked) return picked;
    if (this.mayRun(current, session.projectId)) return current;
    return this.workspace.accounts[DEFAULT_ACCOUNT_ID] ?? DEFAULT_ACCOUNT;
  }

  private recordAccount(session: SessionSummary, account: Account): void {
    if (session.accountId === account.id) return;
    const left: AccountLeft =
      session.accountId === null
        ? { reason: 'started', limitType: null, resetsAt: null }
        : this.whyLeft(session.accountId, session.projectId);
    this.emit({
      type: 'session.account_changed',
      payload: {
        sessionId: session.id,
        accountId: account.id,
        previousAccountId: session.accountId,
        ...left,
      },
    });
  }

  private whyLeft(accountId: string, projectId: string): AccountLeft {
    if (!this.mayRun(this.workspace.accounts[accountId], projectId)) {
      return { reason: 'not_available', limitType: null, resetsAt: null };
    }
    const { sessionThreshold } =
      this.workspace.settings.accountSwitching ?? DEFAULT_ACCOUNT_SWITCHING;
    const availability = availabilityOf(
      Object.values(this.workspace.limits[accountId] ?? {}),
      this.dependencies.now(),
      { sessionThreshold },
    );
    if (availability.state === 'available') {
      return { reason: 'preferred_back', limitType: null, resetsAt: null };
    }
    return {
      reason: availability.state === 'exhausted' ? 'limit_reached' : 'near_limit',
      limitType: availability.limitType,
      resetsAt: availability.resetsAt,
    };
  }

  private accountAfterTurn(sessionId: string, live: LiveSession): Account | null {
    const session = this.workspace.sessions[sessionId];
    const { automatic } = this.workspace.settings.accountSwitching ?? DEFAULT_ACCOUNT_SWITCHING;
    if (!session || !automatic) return null;
    const pick = pickAccountFor(this.workspace, session.projectId, this.dependencies.now());
    if (!pick || pick.everyAccountExhausted || pick.accountId === live.accountId) return null;
    return this.workspace.accounts[pick.accountId] ?? null;
  }

  private retire(sessionId: string, live: LiveSession): void {
    this.live.delete(sessionId);
    this.stopBackgroundWorkOf(sessionId);
    for (const pending of [...this.pending.values()]) {
      if (pending.item.sessionId === sessionId) this.closeAttention(pending, null, 'session_ended');
    }
    live.runtime.close();
  }

  private continueOnAnotherAccount(sessionId: string, live: LiveSession): void {
    const session = this.workspace.sessions[sessionId];
    const project = session ? this.workspace.projects[session.projectId] : undefined;
    if (!session || !project) return;
    this.retire(sessionId, live);
    const moved = this.liveSessionOf(session, project);
    moved.runtime.send({
      messageId: this.dependencies.newId(),
      text: CONTINUE_AFTER_LIMIT,
      images: [],
      priority: 'next',
    });
    this.setSessionState(sessionId, 'working');
  }

  private everyAccountIsOut(sessionId: string): void {
    const session = this.workspace.sessions[sessionId];
    if (!session) return;
    const pick = pickAccountFor(this.workspace, session.projectId, this.dependencies.now());
    const back =
      pick && pick.availability.state !== 'available' ? pick.availability.resetsAt : null;
    this.emit({
      type: 'session.notice',
      payload: { sessionId, code: 'accounts_exhausted', level: 'warning', text: back ?? '' },
    });
  }

  private withEngineFor(
    session: SessionSummary,
    requested: EngineProfileName | undefined,
    chosen: { effort?: EffortLevel | undefined; model?: string | undefined } = {},
  ): SessionSummary {
    const { settings } = this.workspace;
    const profile = requested ?? (session.profile === null ? settings.defaultProfile : null);
    if (profile) this.chooseEngine(session, profile, settings.profiles[profile]);
    if (chosen.effort !== undefined || chosen.model !== undefined) {
      const current = this.engineOf(session);
      const model = chosen.model ?? current.model;
      const effort = chosen.effort ?? current.effort;
      const sameAsProfile = PROFILE_NAMES.find(
        (name) =>
          settings.profiles[name].model === model && settings.profiles[name].effort === effort,
      );
      this.chooseEngine(session, sameAsProfile ?? 'custom', { model, effort });
    }
    return this.workspace.sessions[session.id] ?? session;
  }

  private chooseEngine(
    session: SessionSummary,
    profile: SessionProfile,
    choice: EngineChoice,
  ): void {
    const current = this.workspace.sessions[session.id] ?? session;
    const unchanged =
      current.profile === profile &&
      current.chosenModel === choice.model &&
      current.chosenEffort === choice.effort;
    if (unchanged) return;
    this.emit({
      type: 'session.engine_chosen',
      payload: { sessionId: session.id, profile, model: choice.model, effort: choice.effort },
    });
  }

  private engineOf(session: SessionSummary): EngineChoice {
    const current = this.workspace.sessions[session.id] ?? session;
    if (current.profile === null) {
      return this.workspace.settings.profiles[this.workspace.settings.defaultProfile];
    }
    return { model: current.chosenModel, effort: current.chosenEffort };
  }

  private async applyEngine(sessionId: string): Promise<void> {
    const live = this.live.get(sessionId);
    const session = this.workspace.sessions[sessionId];
    if (!live || !session) return;
    const engine = this.engineOf(session);
    if (sameEngine(live.appliedEngine, engine)) return;
    live.appliedEngine = engine;
    await live.runtime.setEngine(engine.model, engine.effort);
  }

  private fromRuntime(sessionId: string, event: DomainEvent): void {
    if (this.shutDown) return;
    this.dependencies.flushLive();
    const live = this.live.get(sessionId);
    if (event.type === 'session.state_changed') {
      if (live) live.reportsOwnState = true;
      this.setSessionState(sessionId, event.payload.state);
      return;
    }
    if (event.type === 'turn.finished') {
      this.turnFinished(sessionId, live, event.payload);
      return;
    }
    if (event.type === 'usage.rate_limited') {
      const reached = event.payload.status === LIMIT_REACHED && event.payload.usingOverage !== true;
      if (live && reached) live.limitReachedInTurn = true;
      this.emit({
        type: 'usage.rate_limited',
        payload: { ...event.payload, accountId: live?.accountId ?? DEFAULT_ACCOUNT_ID },
      });
      return;
    }
    this.emit(event);
    if (event.type === 'session.failed') {
      this.setRequestsOf(sessionId, OPEN_REQUEST_STATES, 'failed');
      this.alert(sessionId, 'failed');
    }
  }

  private turnFinished(
    sessionId: string,
    live: LiveSession | undefined,
    payload: EventPayload<'turn.finished'>,
  ): void {
    if (isEngineHousekeeping(payload)) return;
    const interrupted = payload.isError && live?.interruptRequested === true;
    if (live && payload.limitReached === true && !live.limitReachedInTurn) {
      this.emit({
        type: 'usage.rate_limited',
        payload: {
          sessionId,
          status: LIMIT_REACHED,
          resetsAt: null,
          limitType: null,
          accountId: live.accountId,
        },
      });
    }
    const limitReached =
      (live?.limitReachedInTurn === true || payload.limitReached === true) && !interrupted;
    if (live) {
      live.interruptRequested = false;
      live.limitReachedInTurn = false;
    }
    const nextAccount = live && !interrupted ? this.accountAfterTurn(sessionId, live) : null;
    if (live && limitReached && nextAccount) {
      this.emit({
        type: 'turn.finished',
        payload: { ...payload, outcome: USAGE_LIMIT_OUTCOME, isError: false, result: '' },
      });
      this.continueOnAnotherAccount(sessionId, live);
      return;
    }
    this.emit({
      type: 'turn.finished',
      payload: interrupted
        ? { ...payload, outcome: INTERRUPTED_OUTCOME, isError: false, result: '' }
        : payload,
    });
    const requestState = interrupted ? 'cancelled' : payload.isError ? 'failed' : 'done';
    const answered = this.requestsAnsweredBy(payload);
    const agentsStillWork = (this.workspace.sessions[sessionId]?.runningAgentIds.length ?? 0) > 0;
    const workGoesOn = requestState === 'done' && agentsStillWork;
    if (workGoesOn) {
      this.setRequestsOf(sessionId, ['waiting'], 'running');
    } else if (answered.length === 0 || interrupted) {
      this.setRequestsOf(sessionId, ['running', 'waiting'], requestState);
    } else {
      for (const requestId of answered) {
        this.emit({ type: 'request.state_changed', payload: { requestId, state: requestState } });
      }
    }
    if (!live?.reportsOwnState) this.setSessionState(sessionId, workGoesOn ? 'working' : 'idle');
    const stoppedWithoutFinishing = limitReached || payload.isError;
    const worthCalling =
      !workGoesOn && (stoppedWithoutFinishing || payload.durationMs >= MINIMUM_TURN_TO_ALERT_MS);
    if (!interrupted && worthCalling) {
      this.alert(sessionId, turnAlertReason(limitReached, payload.isError));
    }
    if (limitReached) this.everyAccountIsOut(sessionId);
    const stillOwesWork = Object.values(this.workspace.requests).some(
      (request) => request.sessionId === sessionId && OPEN_REQUEST_STATES.includes(request.state),
    );
    const after = this.workspace.sessions[sessionId];
    const somethingStillRuns =
      (after?.runningAgentIds.length ?? 0) > 0 || (after?.runningBackgroundIds.length ?? 0) > 0;
    if (live && nextAccount && !stillOwesWork && !somethingStillRuns) {
      this.retire(sessionId, live);
      this.setSessionState(sessionId, 'idle');
    }
  }

  private alert(sessionId: string, reason: AlertReason): void {
    if (!this.workspace.settings.alertsEnabled) return;
    const projectId = this.workspace.sessions[sessionId]?.projectId;
    const projectName = (projectId && this.workspace.projects[projectId]?.name) ?? ALERT_TITLE;
    this.dependencies.alerter.alert(alertFor(projectName, reason));
  }

  private requireProject(projectId: string): ProjectView {
    const project = this.workspace.projects[projectId];
    if (!project) throw new NotFound(`project ${projectId}`);
    return project;
  }

  private requestsAnsweredBy(payload: EventPayload<'turn.finished'>): string[] {
    return (payload.answeredMessageIds ?? []).flatMap((messageId) => {
      const requestId = this.requestOfMessage.get(messageId);
      if (!requestId) return [];
      this.requestOfMessage.delete(messageId);
      const state = this.workspace.requests[requestId]?.state;
      return state && OPEN_REQUEST_STATES.includes(state) ? [requestId] : [];
    });
  }

  private raiseAttention(
    session: SessionSummary,
    request: PermissionRequest,
  ): Promise<AttentionResolution> {
    const transcript = this.transcripts.get(session.id) ?? emptyTranscript(session.id);
    const item: AttentionItem = {
      id: this.dependencies.newId(),
      kind: request.toolName === QUESTION_TOOL ? 'question' : 'permission',
      origin: request.origin,
      sessionId: session.id,
      projectId: session.projectId,
      toolName: request.toolName,
      toolUseId: request.toolUseId,
      agentId: request.agentId,
      asker: identityOf(transcript, request.agentId),
      title: request.title,
      description: request.description,
      reason: request.reason,
      input: request.input,
      questions: request.questions,
      canRemember: request.canRemember,
      startsOnDecline: request.startsOnDecline,
      createdAt: this.dependencies.now().toISOString(),
    };
    return new Promise((resolve) => {
      this.pending.set(item.id, { item, runtimeRequestId: request.requestId, resolve });
      this.emit({ type: 'attention.raised', payload: { item } });
      this.setRequestsOf(session.id, ['running'], 'waiting');
      this.setSessionState(session.id, 'waiting');
      this.alert(session.id, reasonOfAttention(item));
    });
  }

  private abortAttention(sessionId: string, runtimeRequestId: string): void {
    if (this.shutDown) return;
    for (const pending of this.pending.values()) {
      if (pending.item.sessionId === sessionId && pending.runtimeRequestId === runtimeRequestId) {
        this.closeAttention(pending, null, 'aborted');
      }
    }
  }

  private runtimeClosed(sessionId: string): void {
    if (this.shutDown || !this.live.delete(sessionId)) return;
    this.stopBackgroundWorkOf(sessionId);
    for (const pending of this.pending.values()) {
      if (pending.item.sessionId === sessionId) this.closeAttention(pending, null, 'session_ended');
    }
    const state = this.workspace.sessions[sessionId]?.state;
    if (state && BUSY_STATES.includes(state)) {
      this.setRequestsOf(sessionId, OPEN_REQUEST_STATES, 'cancelled');
      this.setSessionState(sessionId, 'stopped');
    }
  }

  private stopBackgroundWorkOf(sessionId: string): void {
    for (const taskId of this.workspace.sessions[sessionId]?.runningBackgroundIds ?? []) {
      this.emit({
        type: 'background.finished',
        payload: { sessionId, taskId, status: 'stopped', summary: '', processEnded: true },
      });
    }
  }

  private closeAttention(
    pending: PendingAttention,
    resolution: AttentionResolution | null,
    reason: 'answered' | 'aborted' | 'session_ended',
  ): void {
    this.pending.delete(pending.item.id);
    this.emit({
      type: 'attention.resolved',
      payload: {
        attentionId: pending.item.id,
        sessionId: pending.item.sessionId,
        resolution,
        reason,
      },
    });
    pending.resolve(resolution ?? { decision: 'deny', message: '' });
  }

  private closeWhatThePreviousRunLeftOpen(): void {
    for (const item of Object.values(this.workspace.attention)) {
      this.emit({
        type: 'attention.resolved',
        payload: {
          attentionId: item.id,
          sessionId: item.sessionId,
          resolution: null,
          reason: 'session_ended',
        },
      });
    }
    for (const session of Object.values(this.workspace.sessions)) {
      this.stopBackgroundWorkOf(session.id);
      if (!BUSY_STATES.includes(session.state)) continue;
      this.setRequestsOf(session.id, OPEN_REQUEST_STATES, 'cancelled');
      this.setSessionState(session.id, 'stopped');
    }
  }

  private setSessionState(sessionId: string, state: SessionState): void {
    if (this.workspace.sessions[sessionId]?.state === state) return;
    this.emit({ type: 'session.state_changed', payload: { sessionId, state } });
  }

  private setRequestsOf(sessionId: string, from: readonly RequestState[], to: RequestState): void {
    for (const request of Object.values(this.workspace.requests)) {
      if (request.sessionId === sessionId && from.includes(request.state)) {
        this.emit({ type: 'request.state_changed', payload: { requestId: request.id, state: to } });
      }
    }
  }

  private emit(event: DomainEvent): void {
    this.remember(this.dependencies.store.append(event));
  }

  private remember(event: EventEnvelope): void {
    this.workspace = applyToWorkspace(this.workspace, event);
    const sessionId = sessionIdOf(event);
    if (!sessionId) return;
    const transcript = this.transcripts.get(sessionId) ?? emptyTranscript(sessionId);
    this.transcripts.set(sessionId, applyToTranscript(transcript, event));
  }
}

function sameIdentity(
  before: Account['identity'],
  now: Omit<NonNullable<Account['identity']>, 'checkedAt'> | null,
): boolean {
  if (before === null || now === null) return before === now;
  return (
    before.organization === now.organization &&
    before.plan === now.plan &&
    before.email === now.email &&
    before.authentication === now.authentication
  );
}

function turnAlertReason(everyAccountIsOut: boolean, failed: boolean): AlertReason {
  if (everyAccountIsOut) return 'accounts_exhausted';
  return failed ? 'failed' : 'finished';
}

function isEngineHousekeeping(payload: EventPayload<'turn.finished'>): boolean {
  return (
    !payload.isError &&
    payload.turns === 0 &&
    payload.inputTokens === 0 &&
    payload.outputTokens === 0 &&
    (payload.answeredMessageIds ?? []).length === 0
  );
}

function sameEngine(a: EngineChoice, b: EngineChoice): boolean {
  return a.model === b.model && a.effort === b.effort;
}

function sessionIdOf(event: EventEnvelope): string | null {
  const prefix = sessionStream('');
  return event.stream.startsWith(prefix) ? event.stream.slice(prefix.length) : null;
}

function titleFrom(text: string, fallback: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length === 0) return fallback;
  return flat.length > SESSION_TITLE_LENGTH ? `${flat.slice(0, SESSION_TITLE_LENGTH - 1)}…` : flat;
}
