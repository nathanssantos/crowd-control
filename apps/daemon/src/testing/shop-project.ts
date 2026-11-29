import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FIXTURES = fileURLToPath(new URL('../../fixtures', import.meta.url));
const IGNORED = ['.env.local', 'CLAUDE.local.md', '.claude/projeto.local.json', '.claude/notas/'];

export const SHOP_ADAPTER = {
  code: { provider: 'github', secret: { file: '.env.local', key: 'GITHUB_TOKEN' } },
  tasks: { provider: 'board', secret: { file: '.env.local', key: 'BOARD_API_TOKEN' } },
  design: { provider: 'canvas', secret: { file: '.env.local', key: 'DESIGN_API_KEY' } },
  local_env: {
    file: '.env.local',
    required: {
      GITHUB_TOKEN: 'reads the reviews',
      BOARD_API_TOKEN: 'reads the board',
      DESIGN_API_KEY: 'reads the design',
      DEV_PASSWORD: 'password of the local persona',
    },
    defaults: { DEV_PASSWORD: 'local-default-password' },
  },
};

export interface ShopOptions {
  adapter?: unknown;
  ignored?: string[];
}

export function shopProject({
  adapter = SHOP_ADAPTER,
  ignored = IGNORED,
}: ShopOptions = {}): string {
  const project = realpathSync(mkdtempSync(join(tmpdir(), 'crowd-control-shop-')));
  execFileSync('git', ['init', '--quiet', project]);
  writeFileSync(join(project, '.gitignore'), `${ignored.join('\n')}\n`);
  mkdirSync(join(project, '.claude', 'skills'), { recursive: true });
  for (const skill of ['setup-project', 'queue']) {
    cpSync(join(FIXTURES, skill), join(project, '.claude', 'skills', skill), { recursive: true });
  }
  if (adapter !== null) {
    writeFileSync(join(project, '.claude', 'projeto.json'), JSON.stringify(adapter));
  }
  return project;
}
