import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AccountProbe, ProbedAccount, UsageWindow } from '@crowd-control/account-probe';
import Database from 'better-sqlite3';
import { type AccountFolders, createAccountFolders } from './account-folders.ts';
import type { Alert } from './alerter.ts';
import { createEventStore, type EventStore } from './event-store.ts';
import { WorkspaceManager } from './workspace-manager.ts';

export const MACHINE_LOGIN = '';

export interface FakeProbe {
  probe: AccountProbe;
  signedIn: Map<string, ProbedAccount>;
  usage: Map<string, UsageWindow[]>;
  asked: (string | null)[];
}

function createFakeProbe(): FakeProbe {
  const signedIn = new Map<string, ProbedAccount>();
  const usage = new Map<string, UsageWindow[]>();
  const asked: (string | null)[] = [];
  return {
    signedIn,
    usage,
    asked,
    probe: {
      inspect: (configDirectory) => {
        asked.push(configDirectory);
        const folder = configDirectory ?? MACHINE_LOGIN;
        const account = signedIn.get(folder) ?? null;
        return Promise.resolve({
          account,
          windows: account ? (usage.get(folder) ?? null) : null,
        });
      },
    },
  };
}

export interface TestBench {
  database: Database.Database;
  store: EventStore;
  alerts: Alert[];
  clock: { advance: (milliseconds: number) => void };
  accountFolders: AccountFolders;
  fake: FakeProbe;
  projectPath: string;
  newManager(): WorkspaceManager;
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
  const fake = createFakeProbe();
  const alerts: Alert[] = [];
  const accountFolders = createAccountFolders({
    root: join(directory, 'claude-accounts'),
    primaryConfigDirectory: join(directory, 'claude-home'),
  });
  return {
    database,
    store,
    fake,
    alerts,
    clock: {
      advance: (milliseconds) => {
        offset += milliseconds;
      },
    },
    accountFolders,
    projectPath: directory,
    newManager: () =>
      new WorkspaceManager({
        store,
        probe: fake.probe,
        alerter: { alert: (alert) => alerts.push(alert) },
        accountFolders,
        newId: () => `id-${String(++nextId)}`,
        now,
      }),
  };
}

export function counter(start = 0, step = 1): () => number {
  let current = start;
  return () => {
    current += step;
    return current;
  };
}
