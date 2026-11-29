import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DomainEvent } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { createSetupBridge } from './setup-bridge.ts';
import { SetupCheckFailed } from './setup-check.ts';
import { createSetupDesk } from './setup-details.ts';
import { SHOP_ADAPTER, shopProject } from './testing/shop-project.ts';
import { pythonRunner } from './skill-files.ts';

const SECRET = 'board-secret-5f1c9a';
const EMAIL = 'person@company.test';

function desk() {
  const events: DomainEvent[] = [];
  return {
    events,
    desk: createSetupDesk({
      bridge: createSetupBridge({
        run: pythonRunner('python3'),
        personalSkillsDirectory: '/no-personal-skills',
      }),
      record: (event) => events.push(event),
      gitEmail: () => Promise.resolve(EMAIL),
    }),
  };
}

function placeOf(path: string) {
  return { id: 'p1', path };
}

describe('what a project asks for', () => {
  it('lists the keys with where to get each one, and who the person is', async () => {
    const path = shopProject();
    writeFileSync(join(path, '.env.local'), 'GITHUB_TOKEN=abc\n');
    const { details, available } = await desk().desk.read(path);
    expect(available).toBe(true);
    expect(details?.keys).toEqual({
      file: { path: join(path, '.env.local'), refusal: null },
      list: [
        {
          name: 'GITHUB_TOKEN',
          description: 'reads the reviews',
          present: true,
          hasDefault: false,
        },
        {
          name: 'BOARD_API_TOKEN',
          description: 'reads the board',
          present: false,
          hasDefault: false,
        },
        {
          name: 'DESIGN_API_KEY',
          description: 'reads the design',
          present: false,
          hasDefault: false,
        },
        {
          name: 'DEV_PASSWORD',
          description: 'password of the local persona',
          present: false,
          hasDefault: true,
        },
      ],
    });
    expect(details?.identity).toEqual({
      provider: 'github',
      login: null,
      emails: [],
      suggestedEmails: [EMAIL],
      file: { path: join(path, '.claude', 'projeto.local.json'), refusal: null },
    });
  });

  it('never carries the value of a key or of a default', async () => {
    const path = shopProject();
    writeFileSync(join(path, '.env.local'), `GITHUB_TOKEN=${SECRET}\n`);
    const answer = JSON.stringify(await desk().desk.read(path));
    expect(answer).not.toContain(SECRET);
    expect(answer).not.toContain(SHOP_ADAPTER.local_env.defaults.DEV_PASSWORD);
  });

  it('a project without an adapter has nothing to set up', async () => {
    const path = shopProject({ adapter: null });
    expect(await desk().desk.read(path)).toEqual({ available: false, details: null });
  });

  it('a file git does not ignore is told before anyone types in it', async () => {
    const path = shopProject({ ignored: [] });
    const { details } = await desk().desk.read(path);
    expect(details?.keys.file.refusal).toBe('not_ignored');
  });

  it('a skill that answers in another format is a failure, never an empty list', async () => {
    const path = shopProject();
    writeFileSync(join(path, '.claude', 'projeto.json'), '{"local_env": "not a block"}');
    await expect(desk().desk.read(path)).rejects.toBeInstanceOf(SetupCheckFailed);
  });
});

describe('saving a key', () => {
  it('goes only to the file the project names, readable only by its owner', async () => {
    const path = shopProject();
    const { desk: setup, events } = desk();
    await setup.saveKey(placeOf(path), {
      name: 'BOARD_API_TOKEN',
      body: { value: `  ${SECRET} ` },
    });
    const file = join(path, '.env.local');
    expect(readFileSync(file, 'utf8')).toBe(`BOARD_API_TOKEN=${SECRET}\n`);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(events).toEqual([
      {
        type: 'setup.saved',
        payload: { projectId: 'p1', what: 'key', name: 'BOARD_API_TOKEN', file },
      },
    ]);
    expect((await setup.read(path)).details?.keys.list[1]?.present).toBe(true);
  });

  it('the default of the project is written without passing through the screen', async () => {
    const path = shopProject();
    await desk().desk.saveKey(placeOf(path), { name: 'DEV_PASSWORD', body: { useDefault: true } });
    expect(readFileSync(join(path, '.env.local'), 'utf8')).toBe(
      'DEV_PASSWORD=local-default-password\n',
    );
  });

  it('a key without a default has none to use', async () => {
    const path = shopProject();
    await expect(
      desk().desk.saveKey(placeOf(path), { name: 'BOARD_API_TOKEN', body: { useDefault: true } }),
    ).rejects.toThrow(/no default/);
  });

  it('a key the project does not ask for is refused', async () => {
    const path = shopProject();
    await expect(
      desk().desk.saveKey(placeOf(path), { name: 'PATH', body: { value: SECRET } }),
    ).rejects.toThrow();
    expect(existsSync(join(path, '.env.local'))).toBe(false);
  });

  it.each([
    ['two lines', 'a\nEVIL=1'],
    ['a carriage return', 'a\rEVIL=1'],
    ['only spaces', '   '],
    ['a null character', 'a\u0000b'],
  ])('%s is not a value', async (_what, value) => {
    const path = shopProject();
    await expect(
      desk().desk.saveKey(placeOf(path), { name: 'BOARD_API_TOKEN', body: { value } }),
    ).rejects.toThrow('one line');
    expect(existsSync(join(path, '.env.local'))).toBe(false);
  });

  it('a file git does not ignore is never written', async () => {
    const path = shopProject({ ignored: [] });
    await expect(
      desk().desk.saveKey(placeOf(path), { name: 'BOARD_API_TOKEN', body: { value: SECRET } }),
    ).rejects.toThrow(/Git does not ignore/);
    expect(existsSync(join(path, '.env.local'))).toBe(false);
  });

  it('an adapter that names a file outside the project writes nothing', async () => {
    const path = shopProject({
      adapter: {
        ...SHOP_ADAPTER,
        local_env: { ...SHOP_ADAPTER.local_env, file: '../stolen.env' },
      },
    });
    await expect(
      desk().desk.saveKey(placeOf(path), { name: 'BOARD_API_TOKEN', body: { value: SECRET } }),
    ).rejects.toThrow(/outside the project/);
    expect(existsSync(join(path, '..', 'stolen.env'))).toBe(false);
  });
});

describe('saving who the person is', () => {
  it('merges into the machine configuration and keeps what was there', async () => {
    const path = shopProject();
    const file = join(path, '.claude', 'projeto.local.json');
    writeFileSync(file, JSON.stringify({ me: { gitlab: 'other' }, timings: { backend: 60 } }));
    await desk().desk.saveIdentity(placeOf(path), { login: 'person', emails: [EMAIL, EMAIL] });
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      me: { gitlab: 'other', github: 'person' },
      timings: { backend: 60 },
      my_emails: [EMAIL],
    });
  });

  it('a machine configuration that is broken is not overwritten', async () => {
    const path = shopProject();
    const file = join(path, '.claude', 'projeto.local.json');
    writeFileSync(file, '{"me": ');
    await expect(
      desk().desk.saveIdentity(placeOf(path), { login: 'person', emails: [EMAIL] }),
    ).rejects.toThrow();
    expect(readFileSync(file, 'utf8')).toBe('{"me": ');
  });
});

describe('a personal note that goes against the team', () => {
  const NOTES = 'first line\nalways squash the branch\nlast line\n';

  function withNotes() {
    const path = shopProject();
    writeFileSync(join(path, 'CLAUDE.local.md'), NOTES);
    return path;
  }

  it('is shown with the rule of the team, and the one outside the project is only shown', async () => {
    const path = withNotes();
    writeFileSync(join(path, 'shared-notes.md'), 'always squash\n');
    const { details } = await desk().desk.read(path);
    expect(details?.notes).toEqual([
      {
        file: join(path, 'CLAUDE.local.md'),
        line: 2,
        kind: 'squash',
        text: 'always squash the branch',
        teamRule: 'merge commit, never squash',
        editable: true,
      },
      {
        file: join(path, 'shared-notes.md'),
        line: 1,
        kind: 'squash',
        text: 'always squash',
        teamRule: 'merge commit, never squash',
        editable: false,
      },
    ]);
  });

  it('can be removed, and only that line goes', async () => {
    const path = withNotes();
    const { desk: setup, events } = desk();
    await setup.decideNote(placeOf(path), {
      line: 2,
      text: 'always squash the branch',
      decision: 'remove',
    });
    expect(readFileSync(join(path, 'CLAUDE.local.md'), 'utf8')).toBe('first line\nlast line\n');
    expect(JSON.stringify(events)).not.toContain('squash');
  });

  it('can be moved to the personal notes', async () => {
    const path = withNotes();
    await desk().desk.decideNote(placeOf(path), {
      line: 2,
      text: 'always squash the branch',
      decision: 'move',
    });
    expect(readFileSync(join(path, 'CLAUDE.local.md'), 'utf8')).toBe('first line\nlast line\n');
    expect(readFileSync(join(path, '.claude', 'notas', 'pessoal.md'), 'utf8')).toBe(
      'always squash the branch\n',
    );
  });

  it('a file that changed since it was read is left alone', async () => {
    const path = withNotes();
    await expect(
      desk().desk.decideNote(placeOf(path), {
        line: 3,
        text: 'always squash the branch',
        decision: 'remove',
      }),
    ).rejects.toThrow(/changed since/);
    expect(readFileSync(join(path, 'CLAUDE.local.md'), 'utf8')).toBe(NOTES);
  });
});
