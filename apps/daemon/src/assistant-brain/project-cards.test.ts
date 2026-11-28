import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProjectSources } from '@crowd-control/assistant-brain';
import { describe, expect, it } from 'vitest';
import { ensureAssistantHome } from '../assistant-home.ts';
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
  const asked: ProjectSources[] = [];
  const cards = createProjectCards({
    projectsFolder: () => root,
    home: () => home,
    writeCard: (sources) => {
      asked.push(sources);
      return Promise.resolve(
        sources.readme === null ? null : `# ${sources.project}\n\n## O que é\nUma loja.`,
      );
    },
  });
  return { root, home, cards, asked };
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
        readme: '# Loja\n',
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
    const sources = projectSources({ name: 'shop', path: join(root, 'shop') });
    expect(sources.claudeMd?.length).toBe(CLAUDE_MD_CHARS + '\n[cortado]'.length);
  });

  it('a missing projects folder has no projects', () => {
    const cards = createProjectCards({
      projectsFolder: () => '/no/such/folder',
      home: () => '/no/such/folder/assistant',
      writeCard: () => Promise.resolve(null),
    });
    expect(cards.index()).toBe('Nenhum projeto na pasta dos projetos.');
  });
});
