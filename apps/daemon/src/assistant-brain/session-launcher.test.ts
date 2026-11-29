import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AssistantCommand } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { createSessionLauncher, requestForTheSession } from './session-launcher.ts';

function setup(said: string | null = 'abre uma sessão no shop e roda os testes') {
  const root = mkdtempSync(join(tmpdir(), 'crowd-control-projects-'));
  mkdirSync(join(root, 'shop'));
  mkdirSync(join(root, 'assistant'));
  mkdirSync(join(root, 'photos'));
  const sent: AssistantCommand[] = [];
  const launch = createSessionLauncher({
    projectsFolder: () => root,
    home: () => join(root, 'assistant'),
    projects: () => [{ name: 'shop', path: join(root, 'shop') }],
    projectIdOf: (path) => (path.endsWith('shop') ? 'project-shop' : null),
    accountFor: (projectId) => (projectId === 'project-shop' ? 'work' : null),
    personSaid: () => said,
    commands: {
      run: (command) => {
        sent.push(command);
        return Promise.resolve({ outcome: 'done', message: null });
      },
    },
    git: (_directory, args) =>
      Promise.resolve(
        args[0] === 'worktree'
          ? `worktree ${join(root, 'shop')}\nHEAD abc\n\nworktree ${join(root, 'shop-feature')}\nHEAD def\n`
          : '',
      ),
  });
  return { root, sent, launch };
}

describe('opening an agent session', () => {
  it('opens inside the project folder, on the account of that project', async () => {
    const { root, sent, launch } = setup();
    expect((await launch({ project: 'shop', request: 'roda os testes' })).text).toBe(
      `Sessão aberta em ${join(root, 'shop')}.`,
    );
    expect(sent).toEqual([
      {
        kind: 'open_session',
        projectId: 'project-shop',
        directory: join(root, 'shop'),
        request:
          'roda os testes\n\nO que a pessoa disse: "abre uma sessão no shop e roda os testes"',
        accountId: 'work',
      },
    ]);
  });

  it('refuses a request that would open the shell mode, and opens nothing', async () => {
    const { sent, launch } = setup();
    const answer = await launch({ project: 'shop', request: ' !npm publish' });
    expect(answer.isError).toBe(true);
    expect(answer.text).toContain('modo shell');
    expect(sent).toEqual([]);
  });

  it('opens in a worktree of the project when one is named', async () => {
    const { root, sent, launch } = setup();
    await launch({ project: 'shop', worktree: 'shop-feature', request: 'continua' });
    expect(sent[0]).toMatchObject({ directory: join(root, 'shop-feature') });
    expect((await launch({ project: 'shop', worktree: 'nope', request: 'x' })).isError).toBe(true);
  });

  it.each([
    ['the projects folder', '.', 'A pasta dos projetos não é um projeto'],
    ['the assistant home', 'assistant', 'A casa do assistente não é um projeto'],
    ['a folder that is not a known project', 'photos', 'não é um projeto conhecido'],
    ['a path that leaves the projects folder', '../elsewhere', 'não é um projeto conhecido'],
  ])('refuses %s', async (_case, project, message) => {
    const { sent, launch } = setup();
    const answer = await launch({ project, request: 'roda os testes' });
    expect(answer.isError).toBe(true);
    expect(answer.text).toContain(message);
    expect(sent).toEqual([]);
  });

  it('the new session gets only the request and the person’s words, nothing of the assistant', () => {
    expect(requestForTheSession('roda os testes', null)).toBe('roda os testes');
    expect(requestForTheSession('roda os testes', 'roda os testes do shop')).toBe(
      'roda os testes\n\nO que a pessoa disse: "roda os testes do shop"',
    );
  });

  it('a session the extension could not open is reported', async () => {
    const { launch, root } = setup(null);
    const failing = createSessionLauncher({
      projectsFolder: () => root,
      home: () => join(root, 'assistant'),
      projects: () => [{ name: 'shop', path: join(root, 'shop') }],
      projectIdOf: () => null,
      accountFor: () => null,
      personSaid: () => null,
      commands: { run: () => Promise.resolve({ outcome: 'expired', message: null }) },
      git: () => Promise.resolve(''),
    });
    expect(await failing({ project: 'shop', request: 'x' })).toEqual({
      text: 'A sessão não abriu.',
      isError: true,
    });
    expect(launch).toBeDefined();
  });
});
