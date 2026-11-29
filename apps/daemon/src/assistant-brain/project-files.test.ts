import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SecretFileMode } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import {
  createProjectFiles,
  HARNESS_MEMORY_REFUSED,
  MAX_LINES,
  MAX_RESULTS,
} from './project-files.ts';
import { createSecretMask, SECRET_MASK } from './secret-mask.ts';

function setup(modes: Record<string, SecretFileMode> = {}, homeDirectory?: string) {
  const root = mkdtempSync(join(tmpdir(), 'crowd-control-files-'));
  const outside = mkdtempSync(join(tmpdir(), 'crowd-control-outside-'));
  const data = mkdtempSync(join(tmpdir(), 'crowd-control-data-'));
  mkdirSync(join(root, 'shop', 'src'), { recursive: true });
  mkdirSync(join(root, 'shop', 'node_modules', 'lib'), { recursive: true });
  writeFileSync(
    join(root, 'shop', 'README.md'),
    Array.from({ length: 300 }, (_, at) => `linha ${String(at + 1)}`).join('\n'),
  );
  writeFileSync(
    join(root, 'shop', 'src', 'cart.ts'),
    'export const total = 1;\nconst deploy = "#deploys";\n',
  );
  writeFileSync(join(root, 'shop', 'node_modules', 'lib', 'cart.ts'), 'deploy');
  writeFileSync(join(root, 'shop', '.env'), 'API_KEY=sk-live-9f8a7b6c5d4e\nPORT=8080\n');
  writeFileSync(join(root, 'shop', '.env.example'), 'API_KEY=\n');
  writeFileSync(join(root, 'shop', 'logo.png'), Buffer.from([0, 1, 2, 3]));
  writeFileSync(join(outside, 'notes.md'), 'fora\n');
  symlinkSync(outside, join(root, 'shop', 'escape'));
  const mask = createSecretMask();
  const files = createProjectFiles({
    projectsFolder: () => root,
    dataDirectory: data,
    ...(homeDirectory === undefined ? {} : { homeDirectory }),
    secretMode: (project) => modes[project] ?? 'names',
    mask,
  });
  return { root, outside, files, mask };
}

describe('reading project files', () => {
  it('a relative path is read inside the projects folder, with a line range', () => {
    const { files } = setup();
    const text = files.readFile({ path: 'shop/README.md', fromLine: 10, toLine: 12 });
    expect(text).toBe('10: linha 10\n11: linha 11\n12: linha 12\n[linhas 10 a 12 de 300]');
  });

  it(`a read stops at ${String(MAX_LINES)} lines`, () => {
    const { files } = setup();
    expect(files.readFile({ path: 'shop/README.md' })).toContain(
      `[linhas 1 a ${String(MAX_LINES)} de 300]`,
    );
  });

  it('tells inside from outside, and a link that leaves the folder counts as outside', () => {
    const { files, outside, root } = setup();
    expect(files.resolve('shop/README.md')).toMatchObject({
      insideProjects: true,
      project: 'shop',
      secret: false,
    });
    expect(files.resolve(join(outside, 'notes.md'))).toMatchObject({
      insideProjects: false,
      project: null,
    });
    expect(files.resolve('shop/escape/notes.md')).toMatchObject({ insideProjects: false });
    expect(files.resolve(root)).toMatchObject({ insideProjects: true, project: null });
  });

  it('a secret file is refused by default, and read when its project lets it, teaching the mask', () => {
    const closed = setup();
    expect(closed.files.resolve('shop/.env')).toMatchObject({
      secret: true,
      secretReadable: false,
    });
    expect(() => closed.files.readFile({ path: 'shop/.env' })).toThrow('arquivo de segredo');
    const open = setup({ shop: 'read' });
    expect(open.files.readFile({ path: 'shop/.env' })).toContain('API_KEY=sk-live-9f8a7b6c5d4e');
    expect(open.mask.mask('vale sk-live-9f8a7b6c5d4e')).toBe(`vale ${SECRET_MASK}`);
  });

  it('lists the key names of the env files, never the values', () => {
    const { files } = setup();
    const names = files.envNames('shop');
    expect(names).toBe('.env: API_KEY, PORT');
    expect(names).not.toContain('sk-live');
    expect(() => files.envNames('nope')).toThrow('Não há projeto nope');
  });

  it('lists a folder and searches by name and by content, skipping dependencies and secrets', () => {
    const { files } = setup();
    expect(files.listFolder('shop').split('\n')).toEqual([
      '.env',
      '.env.example',
      'README.md',
      'escape',
      'logo.png',
      'node_modules/',
      'src/',
    ]);
    expect(files.search({ path: 'shop', name: 'cart' })).toBe('shop/src/cart.ts');
    expect(files.search({ path: 'shop', content: 'DEPLOY' })).toBe(
      'shop/src/cart.ts:2: const deploy = "#deploys";',
    );
    expect(files.search({ path: 'shop', content: 'sk-live' })).toBe('Nada encontrado.');
    expect(() => files.search({ path: 'shop' })).toThrow('Diga o nome');
  });

  it(`a search stops at ${String(MAX_RESULTS)} results`, () => {
    const { files, root } = setup();
    mkdirSync(join(root, 'shop', 'many'));
    for (let at = 0; at < MAX_RESULTS + 10; at += 1)
      writeFileSync(join(root, 'shop', 'many', `f${String(at)}.txt`), 'x');
    expect(files.search({ path: 'shop/many', name: 'f' }).split('\n')).toHaveLength(MAX_RESULTS);
  });

  it('a binary or missing file is not read as text', () => {
    const { files } = setup();
    expect(files.readFile({ path: 'shop/logo.png' })).toBe(
      'Arquivo binário: não é lido como texto.',
    );
    expect(() => files.readFile({ path: 'shop/nope.md' })).toThrow('Não existe');
  });
});

describe('the credential folders of the home', () => {
  function home() {
    const folder = mkdtempSync(join(tmpdir(), 'crowd-control-home-'));
    mkdirSync(join(folder, '.ssh'));
    writeFileSync(join(folder, '.ssh', 'config'), 'Host segredo\n');
    mkdirSync(join(folder, '.claude-work'));
    writeFileSync(join(folder, '.claude-work', 'settings.json'), '{"segredo":1}');
    writeFileSync(join(folder, '.zsh_history'), 'export TOKEN=segredo\n');
    mkdirSync(join(folder, 'Library', 'Application Support', 'Google', 'Chrome', 'Default'), {
      recursive: true,
    });
    writeFileSync(
      join(folder, 'Library', 'Application Support', 'Google', 'Chrome', 'Default', 'Cookies'),
      'segredo',
    );
    writeFileSync(join(folder, 'notes.md'), 'segredo aberto\n');
    return folder;
  }

  it.each([
    ['.ssh', 'config'],
    ['.claude-work', 'settings.json'],
    ['.zsh_history'],
    ['Library', 'Application Support', 'Google', 'Chrome', 'Default', 'Cookies'],
  ])('~/%s is secret and never read', (...parts) => {
    const folder = home();
    const { files } = setup({}, folder);
    const path = join(folder, ...parts);
    expect(files.resolve(path)).toMatchObject({ secret: true, insideProjects: false });
    expect(() => files.readFile({ path })).toThrow('arquivo de segredo');
  });

  it('a search of the home finds nothing inside them, by text or by name', () => {
    const folder = home();
    const { files } = setup({}, folder);
    const found = files.search({ path: folder, content: 'segredo' }).split('\n');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/notes\.md:1: segredo aberto$/);
    expect(files.search({ path: folder, name: 'config' })).toBe('Nada encontrado.');
  });

  it('the data folder reached through a link is secret to a search too', () => {
    const folder = home();
    const realData = join(folder, 'service-data');
    mkdirSync(realData);
    writeFileSync(join(realData, 'state.txt'), 'segredo do serviço\n');
    symlinkSync(realData, join(folder, 'data-link'));
    const files = createProjectFiles({
      projectsFolder: () => folder,
      dataDirectory: join(folder, 'data-link'),
      homeDirectory: folder,
      secretMode: () => 'names',
      mask: createSecretMask(),
    });
    expect(files.search({ path: folder, content: 'serviço' })).toBe('Nada encontrado.');
  });
});

describe('the harness memory', () => {
  function withMemory() {
    const { root, files } = setup();
    mkdirSync(join(root, 'shop', 'docs', 'assistente'), { recursive: true });
    writeFileSync(
      join(root, 'shop', 'docs', 'assistente', 'sim.json'),
      '{"problems":"a rule that fixed it"}\n',
    );
    writeFileSync(join(root, 'shop', 'docs', 'assistente', 'notas.md'), 'a rule that fixed it\n');
    return { root, files };
  }

  it('is never read by the assistant, and the refusal says why', () => {
    const { files } = withMemory();
    expect(() => files.readFile({ path: 'shop/docs/assistente/sim.json' })).toThrow(
      HARNESS_MEMORY_REFUSED,
    );
    expect(files.readFile({ path: 'shop/docs/assistente/notas.md' })).toContain('a rule');
  });

  it('is left out of a content search, and other files are still found', () => {
    const { files } = withMemory();
    const found = files.search({ path: 'shop', content: 'rule that fixed' });
    expect(found).toContain('notas.md');
    expect(found).not.toContain('sim.json');
  });
});
