import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  AgentRuntime,
  ConversationInfo,
  OutgoingMessage,
  RuntimeAccount,
  RuntimeUsage,
  StartSessionOptions,
} from '@crowd-control/agent-runtime';
import type { DomainEvent, EngineChoice, LiveFrame, PermissionMode } from '@crowd-control/protocol';
import Database from 'better-sqlite3';
import { type AccountFolders, createAccountFolders } from './account-folders.ts';
import type { Alert } from './alerter.ts';
import { type AttachmentStore, createAttachmentStore } from './attachments.ts';
import { createEventStore, type EventStore } from './event-store.ts';
import { createLiveBroadcast, type LiveBroadcast } from './live-broadcast.ts';
import { SessionManager } from './session-manager.ts';

export const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

export interface StartedSession {
  options: StartSessionOptions;
  sent: OutgoingMessage[];
  modes: PermissionMode[];
  modeInEffect: PermissionMode | null;
  engines: EngineChoice[];
  interrupts: number;
  closed: boolean;
}

export const MACHINE_LOGIN = '';

export interface FakeRuntime {
  runtime: AgentRuntime;
  signedIn: Map<string, RuntimeAccount>;
  usage: Map<string, RuntimeUsage>;
  started: StartedSession[];
  conversations: ConversationInfo[];
  history: DomainEvent[];
  latest(): StartedSession;
}

function createFakeRuntime(): FakeRuntime {
  const started: StartedSession[] = [];
  const conversations: ConversationInfo[] = [];
  const history: DomainEvent[] = [];
  const signedIn = new Map<string, RuntimeAccount>();
  const usage = new Map<string, RuntimeUsage>();
  return {
    started,
    signedIn,
    usage,
    conversations,
    history,
    latest() {
      const session = started.at(-1);
      if (!session) throw new Error('no session was started');
      return session;
    },
    runtime: {
      inspectAccount: (configDirectory) => {
        const account = signedIn.get(configDirectory ?? MACHINE_LOGIN) ?? null;
        return Promise.resolve({
          account,
          usage: account ? (usage.get(configDirectory ?? MACHINE_LOGIN) ?? null) : null,
        });
      },
      listConversations: () => Promise.resolve(conversations),
      conversationTitle: (_directory, claudeSessionId) =>
        Promise.resolve(
          conversations.find((conversation) => conversation.claudeSessionId === claudeSessionId)
            ?.title ?? null,
        ),
      readHistory: () => Promise.resolve(history),
      startSession(options) {
        const session: StartedSession = {
          options,
          sent: [],
          modes: [],
          modeInEffect: null,
          engines: [],
          interrupts: 0,
          closed: false,
        };
        started.push(session);
        return {
          send(message) {
            session.sent.push(message);
          },
          interrupt() {
            session.interrupts += 1;
            return Promise.resolve();
          },
          setPermissionMode(mode) {
            session.modes.push(mode);
            return Promise.resolve(session.modeInEffect ?? mode);
          },
          setEngine(model, effort) {
            session.engines.push({ model, effort });
            return Promise.resolve();
          },
          close() {
            if (session.closed) return;
            session.closed = true;
            options.handlers.onClosed();
          },
        };
      },
    },
  };
}

export interface TestBench {
  store: EventStore;
  live: LiveBroadcast;
  liveSent: LiveFrame[];
  alerts: Alert[];
  clock: { advance: (milliseconds: number) => void };
  holdLive(): void;
  attachments: AttachmentStore;
  accountFolders: AccountFolders;
  fake: FakeRuntime;
  projectPath: string;
  newManager(): SessionManager;
}

export interface TestBenchOptions {
  databaseOnDisk?: boolean;
}

export const TEST_DATABASE_FILE = 'crowd-control.sqlite';

export function createTestBench({ databaseOnDisk = false }: TestBenchOptions = {}): TestBench {
  const directory = mkdtempSync(join(tmpdir(), 'crowd-control-test-'));
  const database = new Database(databaseOnDisk ? join(directory, TEST_DATABASE_FILE) : ':memory:');
  let tick = 0;
  let offset = 0;
  const now = () => new Date(Date.UTC(2026, 10, 25, 12, 0, tick++) + offset);
  let nextId = 0;
  const store = createEventStore(database, now);
  const fake = createFakeRuntime();
  const liveSent: LiveFrame[] = [];
  const alerts: Alert[] = [];
  let liveHeld = false;
  const live = createLiveBroadcast((flush) => {
    if (!liveHeld) flush();
  });
  live.subscribe((piece) => liveSent.push(piece));
  const attachments = createAttachmentStore(database, join(directory, 'attachments'));
  const accountFolders = createAccountFolders({
    root: join(directory, 'claude-accounts'),
    primaryConfigDirectory: join(directory, 'claude-home'),
  });
  return {
    store,
    fake,
    live,
    liveSent,
    alerts,
    holdLive: () => {
      liveHeld = true;
    },
    clock: {
      advance: (milliseconds) => {
        offset += milliseconds;
      },
    },
    attachments,
    accountFolders,
    projectPath: directory,
    newManager: () =>
      new SessionManager({
        store,
        runtime: fake.runtime,
        alerter: { alert: (alert) => alerts.push(alert) },
        accountFolders,
        publishLive: live.publish,
        readAttachment: attachments.stored,
        flushLive: live.flush,
        newId: () => `id-${String(++nextId)}`,
        now,
      }),
  };
}
