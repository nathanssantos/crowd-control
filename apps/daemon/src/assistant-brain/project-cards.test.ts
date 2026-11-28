import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProjectSources } from '@crowd-control/assistant-brain';
import { describe, expect, it } from 'vitest';
import { ensureAssistantHome } from '../assistant-home.ts';
import { claudeMemoryFolder } from './claude-rules.ts';
import { CLAUDE_MD_CHARS, createProjectCards, projectSources } from './project-cards.ts';

async function folder() {
  const root = mkdtempSync(join(tmpdir(), 'crowd-control-projects-'));
  const home = await ensureAssistantHome(join(root, 'assistant'));
  mkdirSync(join(root, 'shop', '.claude', 'skills', 'deliver'), { recursive: true });
  mkdirSync(join(root, 'shop', '.claude', 'skills', 'review'), { recursive: true });
  writeFileSync(join(root, 'shop', 'CLAUDE.md'), '# shop\nRegras do shop.\n');
  writeFileSync(join(root, 'shop', 'README.md'), '# Loja\n');
  mkdirSync(join(root, 'hub', '.git'), { recursive: true });
  mkdirSync(join(root, 'photos'), { recursive: true });
  mkdirSync(join(root, '.hidden', '.git'), { recursive: true });
  writeFileSync(join(root, 'notes.txt'), 'x');
  const config = mkdtempSync(join(tmpdir(), 'crowd-control-claude-'));
  const asked: ProjectSources[] = [];
  const owners: unknown[] = [];
  const cards = createProjectCards({
    projectsFolder: () => root,
    home: () => home,
    claudeConfigDirectory: () => config,
    writeOwnerCard: (sources) => {
      owners.push(sources);
      return Promise.resolve('- Escreva simples. (CLAUDE.md)');
    },
    writeCard: (sources) => {
      asked.push(sources);
      return Promise.resolve(
        sources.readme === null ? null : `# ${sources.project}\n\n## O que é\nUma loja.`,
      );
    },
  });
  return { root, home, cards, asked, config, owners };
}

describe('project cards', () => {
  it('a project is a folder with a git repository, a CLAUDE.md or a .claude folder', async () => {
    const { cards } = await folder();
    expect(cards.projects().map((project) => project.name)).toEqual(['hub', 'shop']);
  });

  it('nothing is generated until a card is asked for; the index says which exist', async () => {
    const { cards, asked } = await folder();
    expect(cards.index()).toBe('- hub: sem cartão ainda\n- shop: sem cartão ainda');
    expect(asked).toEqual([]);
    await cards.read('shop');
    expect(cards.index()).toBe('- hub: sem cartão ainda\n- shop: cartão em projects/shop.md');
  });

  it('the card is written from the CLAUDE.md, the README and the skill names, once, as a commit', async () => {
    const { cards, asked, home } = await folder();
    expect(await cards.read('shop')).toBe('# shop\n\n## O que é\nUma loja.\n');
    expect(asked).toEqual([
      {
        project: 'shop',
        claudeMd: '# shop\nRegras do shop.\n',
        claudeLocalMd: null,
        readme: '# Loja\n',
        ruleFiles: [],
        memoryIndex: null,
        skills: ['deliver', 'review'],
      },
    ]);
    expect(await cards.read('shop')).toBe('# shop\n\n## O que é\nUma loja.\n');
    expect(asked).toHaveLength(1);
    expect(readFileSync(join(home, 'projects', 'shop.md'), 'utf8')).toMatch(
      /^---\nsources: [0-9a-f]{64}\n---\n/u,
    );
    expect(
      execFileSync('git', ['-C', home, 'log', '-1', '--format=%s'], { encoding: 'utf8' }).trim(),
    ).toBe('card: shop');
  });

  it('a change in the sources writes the card again', async () => {
    const { cards, asked, root } = await folder();
    await cards.read('shop');
    writeFileSync(join(root, 'shop', 'README.md'), '# Loja nova\n');
    await cards.read('shop');
    expect(asked).toHaveLength(2);
  });

  it('a card that could not be written, or an unknown project, is refused', async () => {
    const { cards } = await folder();
    await expect(cards.read('hub')).rejects.toThrow('não pôde ser escrito');
    await expect(cards.read('photos')).rejects.toThrow('Não há projeto photos');
  });

  it('the input to the model is bounded', async () => {
    const { root } = await folder();
    writeFileSync(join(root, 'shop', 'CLAUDE.md'), 'x'.repeat(CLAUDE_MD_CHARS + 500));
    const sources = projectSources({ name: 'shop', path: join(root, 'shop') }, '/no/config');
    expect(sources.claudeMd?.length).toBe(CLAUDE_MD_CHARS + '\n[cortado]'.length);
  });

  it('a missing projects folder has no projects', () => {
    const cards = createProjectCards({
      projectsFolder: () => '/no/such/folder',
      home: () => '/no/such/folder/assistant',
      claudeConfigDirectory: () => '/no/config',
      writeCard: () => Promise.resolve(null),
      writeOwnerCard: () => Promise.resolve(null),
    });
    expect(cards.index()).toBe('Nenhum projeto na pasta dos projetos.');
  });
});

describe('the rules a card carries', () => {
  it('reads the local CLAUDE.md, the rule headings and the project Claude memory index', async () => {
    const { cards, asked, root, config } = await folder();
    writeFileSync(join(root, 'shop', 'CLAUDE.local.md'), 'Só a develop.\n');
    mkdirSync(join(root, 'shop', 'docs', 'rules'), { recursive: true });
    writeFileSync(join(root, 'shop', 'docs', 'rules', 'git.md'), '# Branches\ntexto\n## Tags\n');
    mkdirSync(join(root, 'shop', '.claude', 'rules'), { recursive: true });
    writeFileSync(join(root, 'shop', '.claude', 'rules', 'pr.md'), '# Descrição de PR\n');
    const memory = claudeMemoryFolder(config, join(root, 'shop'));
    mkdirSync(memory, { recursive: true });
    writeFileSync(join(memory, 'MEMORY.md'), '- [Base é develop](base.md)\n');
    await cards.read('shop');
    expect(asked[0]).toMatchObject({
      claudeLocalMd: 'Só a develop.\n',
      ruleFiles: [
        { file: '.claude/rules/pr.md', headings: ['Descrição de PR'] },
        { file: 'docs/rules/git.md', headings: ['Branches', 'Tags'] },
      ],
      memoryIndex: '- [Base é develop](base.md)\n',
    });
    writeFileSync(join(memory, 'MEMORY.md'), '- [Base é main](base.md)\n');
    await cards.read('shop');
    expect(asked).toHaveLength(2);
  });

  it('the owner card is written once from the CLAUDE.md of the config folder, and again when it changes', async () => {
    const { cards, owners, config } = await folder();
    expect(await cards.ownerCard()).toBeNull();
    writeFileSync(join(config, 'CLAUDE.md'), '# Regras\n- Escreva simples.\n');
    expect(await cards.ownerCard()).toBe('- Escreva simples. (CLAUDE.md)\n');
    expect(await cards.ownerCard()).toBe('- Escreva simples. (CLAUDE.md)\n');
    expect(owners).toHaveLength(1);
    writeFileSync(join(config, 'CLAUDE.md'), '# Regras\n- Sem nomes.\n');
    await cards.ownerCard();
    expect(owners).toHaveLength(2);
  });
});
