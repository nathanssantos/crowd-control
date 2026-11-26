import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NotFound, type SessionManager } from './session-manager.ts';
import { createTestBench, type TestBench } from './testing.ts';

function benchWithPolicy(permissions: unknown): {
  bench: TestBench;
  manager: SessionManager;
  projectId: string;
} {
  const bench = createTestBench();
  mkdirSync(join(bench.projectPath, '.claude'), { recursive: true });
  writeFileSync(
    join(bench.projectPath, '.claude', 'crowd-control.json'),
    JSON.stringify({ permissions }),
  );
  const manager = bench.newManager();
  const projectId = manager.registerProject(bench.projectPath, 'Shop').id;
  return { bench, manager, projectId };
}

function ask(manager: SessionManager, projectId: string, target: 'main' | 'new' = 'main') {
  return manager.createRequest({
    projectId,
    text: 'Finish this',
    target: { kind: target },
    priority: 'next',
    attachments: [],
  });
}

describe('the permission policy of a project', () => {
  it('a new session starts in the mode the project says, over the default of the panel', () => {
    const { bench, manager, projectId } = benchWithPolicy({ initialMode: 'plan' });
    manager.updateSettings({ defaultPermissionMode: 'auto' });
    const { sessionId } = ask(manager, projectId);
    expect(bench.fake.latest().options.permissionMode).toBe('plan');
    expect(manager.snapshot().sessions[sessionId]?.permissionMode).toBe('plan');
  });

  it('a session opened in a worktree of the project starts in its mode too', () => {
    const { manager, projectId, bench } = benchWithPolicy({ initialMode: 'plan' });
    manager.updateSettings({ defaultPermissionMode: 'auto' });
    const sessionId = manager.openSessionIn(projectId, bench.projectPath, 'feat/stock');
    expect(manager.snapshot().sessions[sessionId]?.permissionMode).toBe('plan');
  });

  it('a conversation of the terminal taken over by the panel starts in its mode too', async () => {
    const { manager, projectId, bench } = benchWithPolicy({ initialMode: 'plan' });
    bench.fake.conversations.push({
      claudeSessionId: 'claude-old',
      title: 'Release checks',
      firstPrompt: 'Run the release checks',
      lastModifiedAt: '2026-11-20T10:00:00.000Z',
      createdAt: null,
      gitBranch: null,
      sizeBytes: 1000,
    });
    const sessionId = await manager.adoptConversation(projectId, 'claude-old', 'continue', true);
    expect(manager.snapshot().sessions[sessionId]?.permissionMode).toBe('plan');
  });

  it('every session of the project, also a parallel one, gets the rules it always denies', () => {
    const { bench, manager, projectId } = benchWithPolicy({ deny: ['Bash(git push:*)'] });
    ask(manager, projectId);
    ask(manager, projectId, 'new');
    expect(bench.fake.started.map((session) => session.options.deniedRules)).toEqual([
      ['Bash(git push:*)'],
      ['Bash(git push:*)'],
    ]);
  });

  it('a change of the default of the panel leaves the sessions of the project in its mode', async () => {
    const { bench, manager, projectId } = benchWithPolicy({ initialMode: 'default' });
    const { sessionId } = ask(manager, projectId);
    manager.updateSettings({ defaultPermissionMode: 'auto' });
    await Promise.resolve();
    expect(bench.fake.latest().modes).toEqual([]);
    expect(manager.snapshot().sessions[sessionId]?.permissionMode).toBe('default');
  });

  it('a rule written in the file after the session started reaches the next start of the engine', () => {
    const { bench, manager, projectId } = benchWithPolicy({ deny: [] });
    ask(manager, projectId);
    expect(bench.fake.latest().options.deniedRules).toEqual([]);
    writeFileSync(
      join(bench.projectPath, '.claude', 'crowd-control.json'),
      JSON.stringify({ permissions: { deny: ['WebFetch'] } }),
    );
    ask(manager, projectId, 'new');
    expect(bench.fake.latest().options.deniedRules).toEqual(['WebFetch']);
  });

  it('a project without policy keeps the default of the panel and denies nothing of its own', () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    const projectId = manager.registerProject(bench.projectPath, 'Shop').id;
    manager.updateSettings({ defaultPermissionMode: 'auto' });
    ask(manager, projectId);
    expect(bench.fake.latest().options).toMatchObject({ permissionMode: 'auto', deniedRules: [] });
    expect(manager.permissionPolicyOf(projectId)).toMatchObject({ declared: false });
  });

  it('the policy of a project the panel does not know is not found', () => {
    const { manager } = benchWithPolicy({});
    expect(() => manager.permissionPolicyOf('missing')).toThrow(NotFound);
  });
});
