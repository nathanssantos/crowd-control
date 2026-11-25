import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createScriptedRuntime, SLOW_REQUEST_MARKER } from '@crowd-control/agent-runtime-scripted';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { createAccountFolders } from '../account-folders.ts';
import { silentAlerter } from '../alerter.ts';
import { createAttachmentStore } from '../attachments.ts';
import { createEventStore } from '../event-store.ts';
import { Refused, SessionManager } from '../session-manager.ts';
import { TINY_PNG_BASE64 } from '../testing.ts';
import { ask, bashStarted, fleetBench, settled, turnFinished } from './fleet-testing.ts';

function service(home: string) {
  const database = new Database(join(home, 'crowd-control.sqlite'));
  database.pragma('journal_mode = WAL');
  const attachments = createAttachmentStore(database, join(home, 'attachments'));
  let nextId = 0;
  const run = `run-${String(Math.trunc(performance.now() * 1000))}`;
  const manager = new SessionManager({
    store: createEventStore(database, () => new Date()),
    runtime: createScriptedRuntime({ stepDelayMs: 1 }),
    alerter: silentAlerter,
    accountFolders: createAccountFolders({
      root: join(home, 'claude-accounts'),
      primaryConfigDirectory: join(home, 'claude-home'),
    }),
    publishLive: () => undefined,
    flushLive: () => undefined,
    readAttachment: attachments.stored,
    newId: () => `${run}-${String(++nextId)}`,
    now: () => new Date(),
  });
  return { database, manager };
}

describe('a service that dies in the middle of a turn', () => {
  it('shows the session as stopped over the same database, and resumes the same conversation on a click', async () => {
    const home = mkdtempSync(join(tmpdir(), 'crowd-control-crash-'));
    const before = service(home);
    const projectId = before.manager.registerProject(home, 'Shop').id;
    const { sessionId, requestId } = ask(
      before.manager,
      projectId,
      { kind: 'main' },
      `Work ${SLOW_REQUEST_MARKER}`,
    );
    await settled();
    const working = before.manager.snapshot().sessions[sessionId];
    expect(working?.state).toBe('working');
    const conversation = working?.claudeSessionId;
    expect(conversation).not.toBeNull();
    before.database.close();

    const after = service(home);
    const state = after.manager.snapshot();
    expect(state.sessions[sessionId]).toMatchObject({
      state: 'stopped',
      claudeSessionId: conversation,
      runningAgentIds: [],
      runningBackgroundIds: [],
    });
    expect(state.requests[requestId]?.state).toBe('cancelled');
    expect(state.attention).toEqual({});

    const resumed = after.manager.resume(sessionId);
    expect(resumed.sessionId).toBe(sessionId);
    expect(after.manager.snapshot().sessions[sessionId]?.state).toBe('working');
    expect(after.manager.snapshot().requests[resumed.requestId]).toMatchObject({
      text: 'Continue de onde você parou.',
      state: 'running',
    });
    after.manager.shutdown();
    after.database.close();
  });
});

describe('resuming', () => {
  it('opens the process again on the same conversation', () => {
    const { bench, manager, projectId } = fleetBench();
    const { sessionId } = ask(manager, projectId);
    bench.fake.latest().options.handlers.onEvent({
      type: 'session.initialized',
      payload: {
        sessionId,
        claudeSessionId: 'claude-1',
        claudeCodeVersion: '0',
        model: 'm',
        effort: null,
        permissionMode: 'default',
        cwd: bench.projectPath,
        authentication: 'none',
        skills: [],
        slashCommands: [],
        agents: [],
        mcpServers: [],
      },
    });
    const restarted = bench.newManager();
    restarted.resume(sessionId);
    expect(bench.fake.latest().options.resumeClaudeSessionId).toBe('claude-1');
    expect(bench.fake.latest().sent.map((message) => message.text)).toEqual([
      'Continue de onde você parou.',
    ]);
  });

  it('a session that died before its conversation existed gets its request again, with the image', () => {
    const { bench, manager, projectId } = fleetBench();
    const image = bench.attachments.save({
      name: 'print.png',
      mediaType: 'image/png',
      dataBase64: TINY_PNG_BASE64,
    });
    const { sessionId } = manager.createRequest({
      projectId,
      text: 'Finish this:',
      target: { kind: 'main' },
      priority: 'next',
      attachments: [image],
    });
    const restarted = bench.newManager();
    restarted.resume(sessionId);
    expect(bench.fake.latest().sent).toMatchObject([
      { text: 'Finish this:', images: [{ dataBase64: TINY_PNG_BASE64 }] },
    ]);
  });

  it('a session that works, waits or is ready has nothing to resume', () => {
    const { bench, manager, projectId } = fleetBench();
    const { sessionId } = ask(manager, projectId);
    expect(() => manager.resume(sessionId)).toThrow(Refused);
    bench.fake.latest().options.handlers.onEvent(turnFinished(sessionId));
    expect(() => manager.resume(sessionId)).toThrow(Refused);
  });

  it('waits in line like any request when the machine is full', async () => {
    const { bench, manager, projectId, otherProjectId } = fleetBench();
    const { sessionId } = ask(manager, projectId);
    const restarted = bench.newManager();
    restarted.updateSettings({ maxAgentsAtOnce: 1 });
    const other = ask(restarted, otherProjectId);
    const { requestId } = restarted.resume(sessionId);
    expect(restarted.snapshot().requests[requestId]?.state).toBe('queued');
    bench.fake.latest().options.handlers.onEvent(turnFinished(other.sessionId));
    await settled();
    expect(restarted.snapshot().requests[requestId]?.state).toBe('running');
  });
});

describe('what a dead service leaves behind', () => {
  it('heavy work it was running or holding is gone after the restart', async () => {
    const { bench, manager, projectId } = fleetBench({
      heavyWork: [{ label: 'Gate', command: 'yarn ci' }],
    });
    const { sessionId } = ask(manager, projectId);
    const { handlers } = bench.fake.latest().options;
    handlers.onEvent(bashStarted(sessionId, 'gate', 'yarn ci'));
    void handlers.onToolAboutToRun!(
      { toolUseId: 'gate', toolName: 'Bash', agentId: null, input: { command: 'yarn ci' } },
      new AbortController().signal,
    );
    await settled();
    expect(Object.keys(manager.snapshot().heavyWork)).toEqual(['gate']);
    expect(bench.newManager().snapshot().heavyWork).toEqual({});
  });

  it('a request recorded but never handed over is cancelled, not left in line for ever', () => {
    const { bench, manager, projectId } = fleetBench();
    const { sessionId } = ask(manager, projectId);
    bench.fake.latest().options.handlers.onEvent(turnFinished(sessionId));
    bench.store.append({
      type: 'request.created',
      payload: {
        request: {
          id: 'half-written',
          projectId,
          sessionId,
          text: 'Go',
          attachments: [],
          createdAt: '2026-11-25T12:00:00.000Z',
        },
      },
    });
    expect(bench.newManager().snapshot().requests['half-written']?.state).toBe('cancelled');
  });

  it('a session of a worktree that is gone refuses the request instead of starting elsewhere', () => {
    const { bench, manager, projectId } = fleetBench();
    const folder = mkdtempSync(join(tmpdir(), 'crowd-control-gone-'));
    const sessionId = manager.openSessionIn(projectId, folder, 'fix/total');
    rmSync(folder, { recursive: true });
    expect(() => ask(manager, projectId, { kind: 'session', sessionId })).toThrow(Refused);
    expect(bench.fake.started).toEqual([]);
    expect(manager.snapshot().requests).toEqual({});
  });

  it('a request in line for a worktree that is gone when its turn comes is shown as failed', async () => {
    const { bench, manager, projectId } = fleetBench();
    const folder = mkdtempSync(join(tmpdir(), 'crowd-control-gone-'));
    const sessionId = manager.openSessionIn(projectId, folder, 'fix/total');
    manager.updateSettings({ maxAgentsAtOnce: 1 });
    const first = ask(manager, projectId);
    const { requestId } = ask(manager, projectId, { kind: 'session', sessionId });
    rmSync(folder, { recursive: true });
    bench.fake.latest().options.handlers.onEvent(turnFinished(first.sessionId));
    await settled();
    expect(manager.snapshot().requests[requestId]?.state).toBe('failed');
    expect(bench.fake.started).toHaveLength(1);
  });
});
