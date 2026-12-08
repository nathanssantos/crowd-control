import { realpathSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import type { AccountProbe, UsageWindow } from '@crowd-control/account-probe';
import {
  applyToWorkspace,
  assistantViewOf,
  emptyWorkspace,
  everyAccountAtLimit,
  waitingSignature,
  type WorkspaceState,
} from '@crowd-control/core';
import {
  type Account,
  type AccountChangedBody,
  type AccountResponse,
  type AssistantCaption,
  type AssistantSettingsPatch,
  type AssistantStatus,
  assistantSettingsOf,
  DEFAULT_ACCOUNT_ID,
  type DomainEvent,
  type EventEnvelope,
  type FinishedLoop,
  type Pending,
  type PersonaView,
  type Project,
  type TerminalSession,
  type UpdateAccountBody,
  type WorkspaceSettings,
  withAssistantPatch,
} from '@crowd-control/protocol';
import { type AccountFolders, maskedEmail, withEmailsMasked } from './account-folders.ts';
import { ALERT_TITLE, type AlertReason, type Alerter, alertFor } from './alerter.ts';
import { isDirectory } from './directories.ts';
import { NotFound, Refused } from './errors.ts';
import type { EventStore } from './event-store.ts';

export interface WorkspaceManagerDependencies {
  store: EventStore;
  probe: AccountProbe;
  alerter: Alerter;
  accountFolders: AccountFolders;
  newId(): string;
  now(): Date;
}

type Identity = Omit<NonNullable<Account['identity']>, 'checkedAt'>;

type AssistantDomainEvent = Extract<
  DomainEvent,
  {
    type:
      | `assistant.gate.${string}`
      | `assistant.command_${string}`
      | 'assistant.handed_over'
      | 'assistant.taken_back'
      | 'assistant.terminal_seen'
      | 'assistant.project_voice_changed'
      | 'assistant.audio_devices_changed'
      | 'assistant.attachments_changed'
      | 'assistant.front_window_changed'
      | 'assistant.conversation_chosen';
  }
>;

export type SettingsPatch = Partial<Omit<WorkspaceSettings, 'assistant'>> & {
  assistant?: AssistantSettingsPatch;
};

export const USAGE_READ_AFTER_TURN_MS = 1000 * 60; // 1 min

export class WorkspaceManager {
  private workspace: WorkspaceState = emptyWorkspace();
  private readonly finishedLoops = new Map<string, FinishedLoop>();
  private readonly usageReadAt = new Map<string, number>();
  private everyAccountWasAtLimit: boolean;

  constructor(private readonly dependencies: WorkspaceManagerDependencies) {
    for (const event of dependencies.store.readAfter(0)) this.remember(event);
    this.everyAccountWasAtLimit = this.everyAccountIsAtLimit();
  }

  snapshot(): WorkspaceState {
    return this.workspace;
  }

  registerProject(requestedPath: string, name: string | undefined): Project {
    if (!isDirectory(requestedPath)) throw new Refused(`not a directory: ${requestedPath}`);
    const path = resolve(requestedPath);
    const real = realOf(path);
    const existing = Object.values(this.workspace.projects).find(
      (project) => realOf(project.path) === real,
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

  removeProject(projectId: string): void {
    this.requireProject(projectId);
    this.emit({ type: 'project.removed', payload: { projectId } });
  }

  projectPath(projectId: string): string {
    return this.requireProject(projectId).path;
  }

  knownProjects(): { id: string; path: string }[] {
    return Object.values(this.workspace.projects).map(({ id, path }) => ({ id, path }));
  }

  updateSettings(patch: SettingsPatch): WorkspaceSettings {
    const { assistant, features, ...rest } = patch;
    const current = this.workspace.settings;
    const settings: WorkspaceSettings = {
      ...current,
      ...rest,
      ...(assistant === undefined
        ? {}
        : { assistant: withAssistantPatch(assistantSettingsOf(current), assistant) }),
      ...(features === undefined ? {} : { features: { ...current.features, ...features } }),
    };
    this.emit({ type: 'workspace.settings_changed', payload: { settings } });
    return settings;
  }

  recordAssistantStatus(status: AssistantStatus, folder: string | null = null): void {
    const view = assistantViewOf(this.workspace);
    const shown = folder === null ? view.status : view.windows[folder]?.status;
    if (sameJson(shown, status)) return;
    this.emit({
      type: 'assistant.status_changed',
      payload: { status, ...(folder === null ? {} : { folder }) },
    });
  }

  recordAssistantCaption(caption: AssistantCaption, folder: string | null = null): void {
    this.emit({
      type: 'assistant.caption',
      payload: { caption, ...(folder === null ? {} : { folder }) },
    });
  }

  recordDictation(heard: { sessionId: string; utteranceId: string; text: string }): void {
    this.emit({ type: 'assistant.dictation_heard', payload: heard });
  }

  recordAssistantEvent(event: AssistantDomainEvent): void {
    this.emit(event);
  }

  recordPersona(persona: PersonaView): void {
    const before = assistantViewOf(this.workspace).persona;
    if (before !== null && sameJson({ ...before, loadedAt: '' }, { ...persona, loadedAt: '' })) {
      return;
    }
    this.emit({ type: 'assistant.persona_loaded', payload: { persona } });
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
    this.emit({ type: 'account.removed', payload: { accountId } });
    if (account.configDirectory) this.dependencies.accountFolders.remove(account.configDirectory);
  }

  orderAccounts(accountIds: string[]): string[] {
    this.emit({ type: 'accounts.ordered', payload: { accountIds } });
    return this.workspace.accountOrder;
  }

  async checkAccount(accountId: string): Promise<AccountResponse> {
    const before = this.requireAccount(accountId);
    this.usageReadAt.set(accountId, this.dependencies.now().getTime());
    const { account: found, windows } = await this.dependencies.probe.inspect(
      before.configDirectory,
    );
    const current = this.requireAccount(accountId);
    const who: Identity | null = found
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
    if (windows && !this.sameUsage(accountId, windows)) {
      this.emit({ type: 'account.usage_read', payload: { accountId, windows } });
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

  readUsageAfterTurn(accountId: string | null): void {
    if (accountId === null || !this.workspace.accounts[accountId]) return;
    const last = this.usageReadAt.get(accountId);
    const now = this.dependencies.now().getTime();
    if (last !== undefined && now - last < USAGE_READ_AFTER_TURN_MS) return;
    void this.checkAccount(accountId).catch(() => undefined);
  }

  recordAccountChange(terminalId: string, change: AccountChangedBody): void {
    this.requireAccount(change.toAccountId);
    this.emit({ type: 'terminal.account_changed', payload: { terminalId, ...change } });
  }

  recordPendings(projectId: string, pendings: Pending[]): void {
    const project = this.requireProject(projectId);
    const before = this.workspace.pendings[projectId] ?? [];
    if (JSON.stringify(before) === JSON.stringify(pendings)) return;
    this.emit({ type: 'pendings.changed', payload: { projectId, pendings } });
    const known = new Set(before.map((pending) => pending.id));
    const hasNews = pendings.some((pending) => !pending.stale && !known.has(pending.id));
    if (hasNews) this.alert(project.name, 'source');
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

  finishedLoop(projectId: string, scope: string): FinishedLoop | null {
    return this.finishedLoops.get(loopKey(projectId, scope)) ?? null;
  }

  recordLoopFinished(loop: FinishedLoop): void {
    if (!this.workspace.projects[loop.projectId]) return;
    this.emit({ type: 'loop.finished', payload: { loop } });
  }

  recordLoopChanged(projectId: string, scope: string): void {
    if (!this.workspace.projects[projectId]) return;
    this.emit({ type: 'loop.changed', payload: { projectId, scope } });
  }

  recordTerminal(session: TerminalSession): void {
    this.emit({ type: 'terminal.session_seen', payload: { session } });
  }

  forgetTerminal(terminalId: string): void {
    this.emit({ type: 'terminal.session_closed', payload: { terminalId } });
  }

  callForTerminal(projectId: string | null, directory: string): void {
    const project = projectId === null ? undefined : this.workspace.projects[projectId];
    this.alert(project?.name ?? (basename(directory) || ALERT_TITLE), 'terminal');
  }

  private everyAccountIsAtLimit(): boolean {
    return everyAccountAtLimit(this.workspace, this.dependencies.now()) !== null;
  }

  private callWhenEveryAccountIsAtLimit(): void {
    const atLimit = this.everyAccountIsAtLimit();
    if (atLimit && !this.everyAccountWasAtLimit) this.alert(ALERT_TITLE, 'accounts_exhausted');
    this.everyAccountWasAtLimit = atLimit;
  }

  private alert(projectName: string, reason: AlertReason): void {
    if (!this.workspace.settings.alertsEnabled) return;
    this.dependencies.alerter.alert(alertFor(projectName, reason));
  }

  private sameUsage(accountId: string, windows: UsageWindow[]): boolean {
    const known = this.workspace.limits[accountId] ?? {};
    if (Object.keys(known).length !== windows.length) return false;
    return windows.every((window) => {
      const earlier = known[window.limitType];
      return earlier?.utilization === window.utilization && earlier.resetsAt === window.resetsAt;
    });
  }

  private requireProject(projectId: string): Project {
    const project = this.workspace.projects[projectId];
    if (!project) throw new NotFound(`project ${projectId}`);
    return project;
  }

  private requireAccount(accountId: string): Account {
    const account = this.workspace.accounts[accountId];
    if (!account) throw new NotFound(`account ${accountId}`);
    return account;
  }

  private emit(event: DomainEvent): void {
    this.remember(this.dependencies.store.append(event));
    this.callWhenEveryAccountIsAtLimit();
  }

  private remember(event: EventEnvelope): void {
    this.workspace = applyToWorkspace(this.workspace, event);
    if (event.type === 'loop.finished') {
      const { loop } = event.payload;
      this.finishedLoops.set(loopKey(loop.projectId, loop.scope), loop);
    }
    if (event.type === 'project.removed') {
      const prefix = loopKey(event.payload.projectId, '');
      for (const key of [...this.finishedLoops.keys()]) {
        if (key.startsWith(prefix)) this.finishedLoops.delete(key);
      }
    }
  }
}

function sameJson(first: unknown, second: unknown): boolean {
  return JSON.stringify(first) === JSON.stringify(second);
}

function realOf(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

function loopKey(projectId: string, scope: string): string {
  return `${projectId}\u0000${scope}`;
}

function sameIdentity(before: Account['identity'], now: Identity | null): boolean {
  if (before === null || now === null) return before === now;
  return (
    before.organization === now.organization &&
    before.plan === now.plan &&
    before.email === now.email &&
    before.authentication === now.authentication
  );
}
