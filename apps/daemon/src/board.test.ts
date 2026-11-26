import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { BoardFailed, type BoardOptions, createBoard } from './board.ts';
import { NotFound, Refused } from './session-manager.ts';
import { createWorkProject, FIXTURE_TOKEN, type WorkProject } from './work-fixtures.ts';

function boardStateOf(project: WorkProject): Record<string, string> {
  const file = join(project.path, '.claude', 'board-state.json');
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>) : {};
}

async function collectedProject(): Promise<WorkProject> {
  const project = createWorkProject();
  await project.work.refresh(project.path);
  return project;
}

describe('the rules of a board', () => {
  it('a project without the queue skill has no board to write', async () => {
    const project = createWorkProject();
    rmSync(join(project.path, '.claude', 'skills', 'queue'), { recursive: true });
    const board = createBoard(project.boardOptions);
    expect(await board.rules(project.path)).toEqual({ available: false, rules: null });
    await expect(board.read(project.path, 'SHOP-3')).rejects.toBeInstanceOf(NotFound);
  });

  it('the columns come from the collection, and the final ones are closed', async () => {
    const project = await collectedProject();
    expect(await createBoard(project.boardOptions).rules(project.path)).toEqual({
      available: true,
      rules: {
        columns: [
          { name: 'backlog', closed: null },
          { name: 'ready to start', closed: null },
          { name: 'development', closed: null },
          { name: 'review', closed: null },
          { name: 'done', closed: 'final_status' },
        ],
        mover: 'move',
        claimPath: ['ready to start', 'development'],
        blockedBy: null,
      },
    });
  });

  it('a column past the last one that is ours is closed', async () => {
    const project = await collectedProject();
    project.adapt({ tasks: { terminal_status_for_us: 'development', final_statuses: [] } });
    const { rules } = await createBoard(project.boardOptions).rules(project.path);
    expect(rules?.columns.map((column) => column.closed)).toEqual([
      null,
      null,
      null,
      'past_the_last_of_ours',
      'past_the_last_of_ours',
    ]);
  });

  it('before any collection the columns are the ones the project declares', async () => {
    const project = createWorkProject();
    const { rules } = await createBoard(project.boardOptions).rules(project.path);
    expect(rules?.columns.map((column) => column.name)).toContain('development');
  });

  it('with nothing declared either, the columns are the ones the cards are in', async () => {
    const project = createWorkProject();
    project.adapt({ tasks: { statuses: [] } });
    const work: BoardOptions['work'] = {
      latest: () => ({
        available: true,
        snapshot: {
          collectedAt: '2026-11-25T12:00:00.000Z',
          board: { name: null, columns: [] },
          items: ['one', 'two', 'one'].map((status, index) => ({
            key: `K-${String(index)}`,
            title: '',
            status,
            url: null,
            parentKey: null,
            hasDescription: null,
            updatedOn: null,
            queue: 'todo' as const,
            pendingSubtasks: 0,
          })),
          reviews: [],
          sources: { tasks: { state: 'ok' }, code: { state: 'ok' } },
        },
      }),
    };
    const { rules } = await createBoard({ ...project.boardOptions, work }).rules(project.path);
    expect(rules?.columns.map((column) => column.name)).toEqual(['one', 'two']);
  });

  it('a name written differently in the project is matched by the rule of the provider', async () => {
    const project = await collectedProject();
    project.adapt({ tasks: { provider: 'claimable', final_statuses: ['donne'] } });
    const { rules } = await createBoard(project.boardOptions).rules(project.path);
    expect(rules?.mover).toBe('claim');
    expect(rules?.columns.at(-1)).toEqual({ name: 'done', closed: 'final_status' });
  });

  it.each([
    ['a provider that cannot move', { provider: 'readonly' }, 'provider_cannot_move'],
    ['no key to write', { write_secret: undefined }, 'no_write_secret'],
    ['no board declared', { provider: '' }, 'board_not_configured'],
  ])('with %s nothing may move, and it says why', async (_case, tasks, blockedBy) => {
    const project = await collectedProject();
    project.adapt({ tasks });
    const { rules } = await createBoard(project.boardOptions).rules(project.path);
    expect(rules).toMatchObject({ mover: 'none', blockedBy });
  });
});

describe('moving a card', () => {
  const toDevelopment = { from: 'ready to start', to: 'development' };

  it('the provider of the skill moves it, and the status shown is the one read back', async () => {
    const project = await collectedProject();
    const outcome = await createBoard(project.boardOptions).move(
      project.path,
      'SHOP-3',
      toDevelopment,
    );
    expect(outcome).toEqual({
      state: 'moved',
      status: 'development',
      steps: ['ready to start -> development'],
    });
    expect(boardStateOf(project)).toEqual({ 'SHOP-3': 'development' });
  });

  it('checking asks the script and writes nothing', async () => {
    const project = await collectedProject();
    const check = await createBoard(project.boardOptions).checkMove(
      project.path,
      'SHOP-3',
      toDevelopment,
    );
    expect(check).toEqual({
      state: 'allowed',
      status: 'ready to start',
      nextStep: 'ready to start -> development',
      checkedByTheSkill: true,
      assignsToMe: false,
    });
    expect(boardStateOf(project)).toEqual({});
  });

  it('what the script refuses is refused with its reason, in the check and in the move', async () => {
    const project = await collectedProject();
    const board = createBoard(project.boardOptions);
    const toReview = { from: 'ready to start', to: 'review' };
    const refusal = {
      state: 'refused',
      code: 'said_by_the_skill',
      status: 'ready to start',
      reason: `para entrar em "review" faltam ['Test notes']: rascunho e aval antes de mover`,
      needsFields: ['Test notes'],
    };
    expect(await board.checkMove(project.path, 'SHOP-3', toReview)).toEqual(refusal);
    expect(await board.move(project.path, 'SHOP-3', toReview)).toEqual(refusal);
    expect(boardStateOf(project)).toEqual({});
  });

  it.each([
    ['a final column', { from: 'ready to start', to: 'done' }, 'final_status'],
    ['the column it is in', { from: 'ready to start', to: 'Ready to start' }, 'already_there'],
    ['a column the board does not have', { from: 'ready to start', to: 'x' }, 'unknown_column'],
  ])('%s is refused before the script is asked', async (_case, move, code) => {
    const project = await collectedProject();
    const board = createBoard(project.boardOptions);
    expect(await board.checkMove(project.path, 'SHOP-3', move)).toMatchObject({
      state: 'refused',
      code,
    });
    expect(await board.move(project.path, 'SHOP-3', move)).toMatchObject({
      state: 'refused',
      code,
    });
    expect(boardStateOf(project)).toEqual({});
  });

  it('a card that moved on the board meanwhile is not moved from where the person saw it', async () => {
    const project = await collectedProject();
    const board = createBoard(project.boardOptions);
    await board.move(project.path, 'SHOP-3', toDevelopment);
    expect(await board.move(project.path, 'SHOP-3', { ...toDevelopment, to: 'backlog' })).toEqual({
      state: 'refused',
      code: 'moved_meanwhile',
      status: 'development',
      reason: null,
      needsFields: [],
    });
    expect(boardStateOf(project)).toEqual({ 'SHOP-3': 'development' });
  });

  it('a walk that stops half way says where it stopped', async () => {
    const project = await collectedProject();
    project.adapt({ tasks: { stops_at: 'backlog' } });
    const outcome = await createBoard(project.boardOptions).move(
      project.path,
      'SHOP-3',
      toDevelopment,
    );
    expect(outcome).toEqual({
      state: 'stopped',
      status: 'backlog',
      steps: ['ready to start -> backlog'],
      reason: "sem transicao de 'backlog'",
      needsFields: [],
    });
  });

  it('a provider that only claims moves along the claim path, and says it also assigns', async () => {
    const project = await collectedProject();
    project.adapt({ tasks: { provider: 'claimable' } });
    const board = createBoard(project.boardOptions);
    expect(await board.checkMove(project.path, 'SHOP-3', toDevelopment)).toMatchObject({
      state: 'allowed',
      checkedByTheSkill: false,
      assignsToMe: true,
    });
    expect(
      await board.move(project.path, 'SHOP-3', { from: 'ready to start', to: 'review' }),
    ).toMatchObject({ state: 'refused', code: 'outside_the_claim_path' });
    expect(await board.move(project.path, 'SHOP-3', toDevelopment)).toMatchObject({
      state: 'moved',
      status: 'development',
    });
  });

  it('a card somebody else holds is refused with what the provider said', async () => {
    const project = await collectedProject();
    project.adapt({ tasks: { provider: 'claimable', owned_by: 'outra conta' } });
    const board = createBoard(project.boardOptions);
    expect(await board.move(project.path, 'SHOP-3', toDevelopment)).toMatchObject({
      state: 'refused',
      code: 'said_by_the_skill',
      reason: 'o card ja esta com outra conta',
      status: 'ready to start',
    });
  });

  it('two moves of the same card at once: the second is refused, then it may move again', async () => {
    const project = await collectedProject();
    const board = createBoard(project.boardOptions);
    const first = board.move(project.path, 'SHOP-3', toDevelopment);
    await expect(board.move(project.path, 'SHOP-3', toDevelopment)).rejects.toBeInstanceOf(Refused);
    expect(await first).toMatchObject({ state: 'moved' });
    expect(
      await board.move(project.path, 'SHOP-3', { from: 'development', to: 'backlog' }),
    ).toMatchObject({ state: 'moved', status: 'backlog' });
  });

  it.each(['../SHOP-3', '--help', 'a/b', 'a?b=1', '', 'a'.repeat(65)])(
    'a key that is not a plain name never reaches the skill: %j',
    async (key) => {
      const project = await collectedProject();
      const run = vi.fn<NonNullable<BoardOptions['run']>>();
      const board = createBoard({ ...project.boardOptions, run });
      await expect(board.read(project.path, key)).rejects.toBeInstanceOf(NotFound);
      await expect(board.move(project.path, key, toDevelopment)).rejects.toBeInstanceOf(NotFound);
      expect(run).not.toHaveBeenCalled();
    },
  );
});

describe('reading a card', () => {
  it('brings the description, the parent, the children, and what the registry knows', async () => {
    const project = await collectedProject();
    const reading = await createBoard(project.boardOptions).read(project.path, 'SHOP-3');
    expect(reading).toEqual({
      card: {
        key: 'SHOP-3',
        title: 'Supplier screen',
        status: 'ready to start',
        url: 'https://example.test/t/SHOP-3',
        owner: null,
        type: null,
        description: 'Form with name and tax number.\n\n<b>No html is drawn.</b>',
        parent: { key: 'SHOP-1', title: null, status: null, url: null },
        children: [],
      },
      problem: null,
      deliveries: [
        {
          review: '12',
          stage: 'review_draft',
          branch: 'feat/supplier-form',
          hoursCard: null,
          hours: [{ at: '2026-11-24T12:00:00Z', hours: 1.5, description: 'Form layout' }],
        },
      ],
      hoursCard: 'SHOP-3',
    });
    const parent = await createBoard(project.boardOptions).read(project.path, 'SHOP-1');
    expect(parent.card?.children.map((child) => child.key)).toEqual(['SHOP-2', 'SHOP-3']);
  });

  it('a board that does not answer says why, and the registry still arrives', async () => {
    const project = await collectedProject();
    project.mark('board-broken');
    const reading = await createBoard(project.boardOptions).read(project.path, 'SHOP-3');
    expect(reading.card).toBeNull();
    expect(reading.problem).toMatch(/the board refused the token/);
    expect(reading.deliveries).toHaveLength(1);
  });

  it('the key of the board never comes back, not even inside an error', async () => {
    const project = await collectedProject();
    project.mark('board-broken');
    const board = createBoard(project.boardOptions);
    const reading = await board.read(project.path, 'SHOP-3');
    expect(JSON.stringify(reading)).not.toContain(FIXTURE_TOKEN);
    expect(reading.problem).toContain('•••');
  });

  it('a provider that cannot read a card says so instead of failing', async () => {
    const project = await collectedProject();
    project.adapt({ tasks: { provider: 'readonly' } });
    const reading = await createBoard(project.boardOptions).read(project.path, 'SHOP-3');
    expect(reading).toMatchObject({
      card: null,
      problem: 'o provedor deste board não lê um card',
    });
  });

  it('a registry that cannot be read counts as none', async () => {
    const project = await collectedProject();
    writeFileSync(join(project.path, '.claude', 'deliveries.json'), 'not json');
    const reading = await createBoard(project.boardOptions).read(project.path, 'SHOP-3');
    expect(reading.deliveries).toEqual([]);
    expect(reading.card?.key).toBe('SHOP-3');
  });

  it('an adapter that cannot be read fails the bridge with the reason', async () => {
    const project = await collectedProject();
    writeFileSync(join(project.path, '.claude', 'projeto.json'), '{');
    await expect(
      createBoard(project.boardOptions).read(project.path, 'SHOP-3'),
    ).rejects.toBeInstanceOf(BoardFailed);
  });

  it('an answer in another format is a failure, never a card', async () => {
    const project = await collectedProject();
    const board = createBoard({
      ...project.boardOptions,
      run: () => Promise.resolve('{"card":{"key":1}}'),
    });
    await expect(board.read(project.path, 'SHOP-3')).rejects.toBeInstanceOf(BoardFailed);
    const silent = createBoard({ ...project.boardOptions, run: () => Promise.resolve('') });
    await expect(silent.read(project.path, 'SHOP-3')).rejects.toBeInstanceOf(BoardFailed);
  });
});

describe('the hours of a card', () => {
  it('come from the time tracking skill, with their total and the id of each entry', async () => {
    const project = await collectedProject();
    expect(await createBoard(project.boardOptions).hours(project.path, 'SHOP-3')).toEqual({
      available: true,
      card: 'SHOP-3',
      entries: [
        { id: '1', at: '2026-11-24T09:00', hours: 1.5, description: 'Form layout' },
        { id: '2', at: '2026-11-24T14:00', hours: 0.75, description: 'Validation' },
      ],
      totalHours: 2.25,
      canDelete: true,
    });
  });

  it('a time tracking skill that cannot delete yet offers no deletion', async () => {
    const project = await collectedProject();
    project.mark('hours-without-delete');
    expect(await createBoard(project.boardOptions).hours(project.path, 'SHOP-3')).toMatchObject({
      available: true,
      totalHours: 2.25,
      canDelete: false,
    });
  });

  it('a tracker that is not the board asks for the hours card of the registry', async () => {
    const project = await collectedProject();
    project.adapt({ time_tracking: { provider: 'another' } });
    expect(await createBoard(project.boardOptions).hours(project.path, 'SHOP-3')).toEqual({
      available: false,
      card: null,
      entries: [],
      totalHours: 0,
      canDelete: false,
    });
    const registry = join(project.path, '.claude', 'deliveries.json');
    writeFileSync(
      registry,
      JSON.stringify({ deliveries: [{ review: 12, card: 'SHOP-3', hours_card: 'SHOP-9' }] }),
    );
    expect(await createBoard(project.boardOptions).hours(project.path, 'SHOP-3')).toMatchObject({
      available: true,
      card: 'SHOP-9',
      totalHours: 0,
    });
  });

  it('a project without the time tracking skill has no hours to show', async () => {
    const project = await collectedProject();
    rmSync(join(project.path, '.claude', 'skills', 'log-time'), { recursive: true });
    expect(await createBoard(project.boardOptions).hours(project.path, 'SHOP-3')).toMatchObject({
      available: false,
    });
  });

  it('what the time tracking skill refuses fails with its reason', async () => {
    const project = await collectedProject();
    project.mark('hours-refused');
    await expect(createBoard(project.boardOptions).hours(project.path, 'SHOP-3')).rejects.toThrow(
      'projeto.json sem o bloco time_tracking',
    );
  });
});
