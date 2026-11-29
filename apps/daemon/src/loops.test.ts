import { cpSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  createLoopReader,
  LoopBridgeFailed,
  LoopChangeRefused,
  LoopNotFound,
  loopReaderOptions,
  type LoopReaderOptions,
  LoopSkillMissing,
} from './loops.ts';

const FIXTURE_LOOP_SKILL = fileURLToPath(new URL('../fixtures/workflow-loop', import.meta.url));
const FIXTURE_LEDGER = fileURLToPath(new URL('../fixtures/loops/epic-9.md', import.meta.url));

function workspace(): { project: string; personal: string; options: LoopReaderOptions } {
  const root = mkdtempSync(join(tmpdir(), 'crowd-control-loops-'));
  const project = join(root, 'project');
  const personal = join(root, 'personal-skills');
  mkdirSync(join(project, '.claude', 'loops'), { recursive: true });
  mkdirSync(personal, { recursive: true });
  return {
    project,
    personal,
    options: loopReaderOptions({ python: 'python3', personalSkillsDirectory: personal }),
  };
}

function installSkill(directory: string): void {
  cpSync(FIXTURE_LOOP_SKILL, join(directory, 'workflow-loop'), { recursive: true });
}

function writeLedger(project: string, scope: string): void {
  cpSync(FIXTURE_LEDGER, join(project, '.claude', 'loops', `${scope}.md`));
}

describe('reading the loops of a project', () => {
  it('a project without the loop skill has no loops to offer', async () => {
    const { project, options } = workspace();
    writeLedger(project, 'epic-9');
    const reader = createLoopReader(options);
    expect(await reader.list(project)).toEqual({ available: false, loops: [], unreadable: [] });
    await expect(reader.read({ projectPath: project, scope: 'epic-9' })).rejects.toBeInstanceOf(
      LoopSkillMissing,
    );
  });

  it('the list comes from the skill of the project, with the counts of each loop', async () => {
    const { project, options } = workspace();
    installSkill(join(project, '.claude', 'skills'));
    writeLedger(project, 'epic-9');
    const listing = await createLoopReader(options).list(project);
    expect(listing.available).toBe(true);
    expect(listing.loops).toHaveLength(1);
    expect(listing.loops[0]).toMatchObject({
      scope: 'epic-9',
      title: 'epic-9 — Supplier form',
      status: 'PAUSED',
      mode: 'performance',
      lastTick: '2026-11-20T11:00:00Z',
      reportUrl: 'https://example.test/reports/epic-9',
      counts: { done: 1, open: 3, inProgress: 1, blocked: 0, dropped: 0 },
    });
  });

  it('a loop is read with its items, what can start now, what is stuck and its questions', async () => {
    const { project, options } = workspace();
    installSkill(join(project, '.claude', 'skills'));
    writeLedger(project, 'epic-9');
    const ledger = await createLoopReader(options).read({ projectPath: project, scope: 'epic-9' });
    expect(ledger).toMatchObject({
      scope: 'epic-9',
      status: 'PAUSED',
      limits: { devTotal: null, devPerLane: null, reviewers: null },
      startedAt: '2026-11-20T10:00:00Z',
      endedAt: null,
      reportUrl: 'https://example.test/reports/epic-9',
      ready: ['3'],
      stuck: { '5': ['depende do item 99, que não existe'] },
      questions: [
        {
          text: 'Which centre?',
          blocking: true,
          askedAt: '2026-11-20T10:30:00Z',
          answeredAt: null,
        },
        {
          text: 'Old one',
          blocking: false,
          askedAt: '2026-11-20T10:10:00Z',
          answeredAt: '2026-11-20T10:20:00Z',
        },
      ],
    });
    expect(ledger.items.map((item) => [item.number, item.state, item.lane, item.deps])).toEqual([
      ['1', 'done', 'docs', []],
      ['2', 'in progress', 'back', ['1']],
      ['3', 'open', 'front', ['1']],
      ['4', 'open', 'docs', ['2', '3']],
      ['5', 'open', 'front', ['99']],
    ]);
  });

  it('a loop replanned in the middle is read as it is now: item added, item finished, dependency changed', async () => {
    const { project, options } = workspace();
    installSkill(join(project, '.claude', 'skills'));
    writeLedger(project, 'epic-9');
    const reader = createLoopReader(options);
    const before = await reader.read({ projectPath: project, scope: 'epic-9' });
    expect(before.items).toHaveLength(5);
    expect(before.ready).toEqual(['3']);

    const file = join(project, '.claude', 'loops', 'epic-9.md');
    const replanned = readFileSync(file, 'utf8')
      .replace('| 3 | Screen | open | front | 1 |', '| 3 | Screen | done | front | 1 |')
      .replace('| 5 | Orphan | open | front | 99 |', '| 5 | Orphan | open | front | 3 |')
      .concat('| 6 | Release notes | open | docs | 4 |\n');
    writeFileSync(file, replanned);

    const after = await reader.read({ projectPath: project, scope: 'epic-9' });
    expect(after.items.map((item) => [item.number, item.state, item.deps])).toEqual([
      ['1', 'done', []],
      ['2', 'in progress', ['1']],
      ['3', 'done', ['1']],
      ['4', 'open', ['2', '3']],
      ['5', 'open', ['3']],
      ['6', 'open', ['4']],
    ]);
    expect(after.ready).toEqual(['5']);
    expect(after.stuck).toEqual({});
    expect((await reader.list(project)).loops[0]?.counts).toMatchObject({ done: 2, open: 3 });
  });

  it('an item is given as done from the panel, through the command of the skill itself', async () => {
    const { project, options } = workspace();
    installSkill(join(project, '.claude', 'skills'));
    writeLedger(project, 'epic-9');
    const reader = createLoopReader(options);
    const ledger = await reader.markItem(
      { projectPath: project, scope: 'epic-9' },
      { itemNumber: '3', state: 'done' },
    );
    expect(ledger.items.find((item) => item.number === '3')?.state).toBe('done');
    expect(
      (await reader.read({ projectPath: project, scope: 'epic-9' })).items.find(
        (item) => item.number === '3',
      )?.state,
    ).toBe('done');
  });

  it('an item can be reopened or dropped the same way', async () => {
    const { project, options } = workspace();
    installSkill(join(project, '.claude', 'skills'));
    writeLedger(project, 'epic-9');
    const reader = createLoopReader(options);
    expect(
      (
        await reader.markItem(
          { projectPath: project, scope: 'epic-9' },
          { itemNumber: '1', state: 'open' },
        )
      ).items.find((item) => item.number === '1')?.state,
    ).toBe('open');
    expect(
      (
        await reader.markItem(
          { projectPath: project, scope: 'epic-9' },
          { itemNumber: '5', state: 'dropped' },
        )
      ).items.find((item) => item.number === '5')?.state,
    ).toBe('dropped');
  });

  it('an item the loop does not have is refused with what the skill said, and nothing changes', async () => {
    const { project, options } = workspace();
    installSkill(join(project, '.claude', 'skills'));
    writeLedger(project, 'epic-9');
    const reader = createLoopReader(options);
    const before = readFileSync(join(project, '.claude', 'loops', 'epic-9.md'), 'utf8');
    await expect(
      reader.markItem(
        { projectPath: project, scope: 'epic-9' },
        { itemNumber: '42', state: 'done' },
      ),
    ).rejects.toThrow('item 42 não encontrado no ledger');
    await expect(
      reader.markItem(
        { projectPath: project, scope: 'epic-9' },
        { itemNumber: '3; rm -rf', state: 'done' },
      ),
    ).rejects.toBeInstanceOf(LoopNotFound);
    expect(readFileSync(join(project, '.claude', 'loops', 'epic-9.md'), 'utf8')).toBe(before);
  });

  it('a whole loop is given as done, with the time it ended, and can be reopened as paused', async () => {
    const { project, options } = workspace();
    installSkill(join(project, '.claude', 'skills'));
    writeLedger(project, 'epic-9');
    const reader = createLoopReader(options);
    const closed = await reader.setStatus({ projectPath: project, scope: 'epic-9' }, 'done');
    expect(closed).toMatchObject({ status: 'DONE', endedAt: '2026-11-25T12:00:00Z' });
    expect((await reader.list(project)).loops[0]?.status).toBe('DONE');
    expect(
      (await reader.setStatus({ projectPath: project, scope: 'epic-9' }, 'paused')).status,
    ).toBe('PAUSED');
  });

  it('a loop is paused with the question that waits, through the command of the skill', async () => {
    const { project, options } = workspace();
    installSkill(join(project, '.claude', 'skills'));
    writeLedger(project, 'epic-9');
    const file = join(project, '.claude', 'loops', 'epic-9.md');
    writeFileSync(file, readFileSync(file, 'utf8').replace('status:  PAUSED', 'status:  RUNNING'));
    const paused = await createLoopReader(options).pause(
      { projectPath: project, scope: 'epic-9' },
      'Which tax rule?',
    );
    expect(paused.status).toBe('PAUSED');
    expect(paused.questions[0]).toEqual({
      pauseNote: true,
      text: 'Which tax rule?',
      blocking: true,
      askedAt: '2026-11-25T12:00:00Z',
      answeredAt: null,
    });
  });

  it('a paused loop is resumed, and its heartbeat starts again', async () => {
    const { project, options } = workspace();
    installSkill(join(project, '.claude', 'skills'));
    writeLedger(project, 'epic-9');
    const resumed = await createLoopReader(options).resume({
      projectPath: project,
      scope: 'epic-9',
    });
    expect(resumed).toMatchObject({ status: 'RUNNING', lastTick: '2026-11-25T12:00:00Z' });
  });

  it('a loop offers the modes of the skill, and changes to one of them', async () => {
    const { project, options } = workspace();
    installSkill(join(project, '.claude', 'skills'));
    writeLedger(project, 'epic-9');
    const reader = createLoopReader(options);
    const before = await reader.read({ projectPath: project, scope: 'epic-9' });
    expect(before.modes).toEqual([
      { name: 'economic', limits: { devTotal: 1, devPerLane: 1, reviewers: 3 } },
      { name: 'balanced', limits: { devTotal: 5, devPerLane: 1, reviewers: 5 } },
      { name: 'performance', limits: { devTotal: null, devPerLane: null, reviewers: null } },
    ]);
    const changed = await reader.setMode({ projectPath: project, scope: 'epic-9' }, 'economic');
    expect(changed).toMatchObject({ mode: 'economic', limits: { devTotal: 1 } });
  });

  it('a mode the skill does not know is refused with what it said', async () => {
    const { project, options } = workspace();
    installSkill(join(project, '.claude', 'skills'));
    writeLedger(project, 'epic-9');
    await expect(
      createLoopReader(options).setMode({ projectPath: project, scope: 'epic-9' }, 'turbo'),
    ).rejects.toThrow('modo desconhecido: turbo');
  });

  it('a loop that is running right now is not changed from the panel', async () => {
    const { project, options } = workspace();
    installSkill(join(project, '.claude', 'skills'));
    writeLedger(project, 'epic-9');
    const file = join(project, '.claude', 'loops', 'epic-9.md');
    writeFileSync(file, readFileSync(file, 'utf8').replace('status:  PAUSED', 'status:  RUNNING'));
    const whileItBeats = createLoopReader({
      ...options,
      now: () => new Date('2026-11-20T11:02:00Z'),
    });
    await expect(
      whileItBeats.markItem(
        { projectPath: project, scope: 'epic-9' },
        { itemNumber: '3', state: 'done' },
      ),
    ).rejects.toBeInstanceOf(LoopChangeRefused);
    await expect(
      whileItBeats.setStatus({ projectPath: project, scope: 'epic-9' }, 'done'),
    ).rejects.toBeInstanceOf(LoopChangeRefused);
    await expect(
      whileItBeats.pause({ projectPath: project, scope: 'epic-9' }, 'Why?'),
    ).rejects.toBeInstanceOf(LoopChangeRefused);
    await expect(
      whileItBeats.resume({ projectPath: project, scope: 'epic-9' }),
    ).rejects.toBeInstanceOf(LoopChangeRefused);
    await expect(
      whileItBeats.setMode({ projectPath: project, scope: 'epic-9' }, 'economic'),
    ).rejects.toBeInstanceOf(LoopChangeRefused);
    const longAfter = createLoopReader({ ...options, now: () => new Date('2026-11-25T11:02:00Z') });
    expect(
      (await longAfter.setStatus({ projectPath: project, scope: 'epic-9' }, 'done')).status,
    ).toBe('DONE');
  });

  it('the personal copy of the skill wins over the copy of the project', async () => {
    const { project, personal, options } = workspace();
    installSkill(personal);
    mkdirSync(join(project, '.claude', 'skills', 'workflow-loop'), { recursive: true });
    writeFileSync(
      join(project, '.claude', 'skills', 'workflow-loop', 'ledger.py'),
      'raise SystemExit(3)',
    );
    writeLedger(project, 'epic-9');
    expect((await createLoopReader(options).list(project)).loops).toHaveLength(1);
  });

  it('a scope that is not a plain file name, or has no ledger, is not found', async () => {
    const { project, options } = workspace();
    installSkill(join(project, '.claude', 'skills'));
    const reader = createLoopReader(options);
    await expect(
      reader.read({ projectPath: project, scope: '../../etc/passwd' }),
    ).rejects.toBeInstanceOf(LoopNotFound);
    await expect(reader.read({ projectPath: project, scope: '.hidden' })).rejects.toBeInstanceOf(
      LoopNotFound,
    );
    await expect(reader.read({ projectPath: project, scope: 'missing' })).rejects.toBeInstanceOf(
      LoopNotFound,
    );
  });

  it('the list is read again only when a ledger changed', async () => {
    const { project, options } = workspace();
    installSkill(join(project, '.claude', 'skills'));
    writeLedger(project, 'epic-9');
    const run = vi.fn<NonNullable<LoopReaderOptions['run']>>(() =>
      Promise.resolve(JSON.stringify({ schemaVersion: 1, loops: [], unreadable: [] })),
    );
    const reader = createLoopReader({ ...options, run });
    await reader.list(project);
    await reader.list(project);
    expect(run).toHaveBeenCalledTimes(1);

    const later = new Date(Date.now() + 5000);
    utimesSync(join(project, '.claude', 'loops', 'epic-9.md'), later, later);
    await reader.list(project);
    expect(run).toHaveBeenCalledTimes(2);

    writeLedger(project, 'epic-10');
    await reader.list(project);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('a skill that fails to run is reported as a failure of the bridge', async () => {
    const { project, options } = workspace();
    mkdirSync(join(project, '.claude', 'skills', 'workflow-loop'), { recursive: true });
    writeFileSync(
      join(project, '.claude', 'skills', 'workflow-loop', 'ledger.py'),
      'raise SystemExit(3)',
    );
    writeLedger(project, 'epic-9');
    await expect(createLoopReader(options).list(project)).rejects.toBeInstanceOf(LoopBridgeFailed);
  });

  it('an answer of the bridge in another format is refused', async () => {
    const { project, options } = workspace();
    installSkill(join(project, '.claude', 'skills'));
    writeLedger(project, 'epic-9');
    const reader = createLoopReader({
      ...options,
      run: () => Promise.resolve('{"schemaVersion":2}'),
    });
    await expect(reader.list(project)).rejects.toBeInstanceOf(LoopBridgeFailed);
    await expect(reader.read({ projectPath: project, scope: 'epic-9' })).rejects.toBeInstanceOf(
      LoopBridgeFailed,
    );
  });
});
