import type { DirectoryListing } from '@crowd-control/protocol';

const DEMO_HOME = '/home/dev';

interface DemoFolder {
  name: string;
  hasClaudeConfig?: boolean;
}

const FOLDERS: Partial<Record<string, DemoFolder[]>> = {
  '/': [{ name: 'home' }],
  '/home': [{ name: 'dev' }],
  '/home/dev': [{ name: 'documentos' }, { name: 'projetos' }],
  '/home/dev/documentos': [],
  '/home/dev/projetos': [
    { name: 'estoque', hasClaudeConfig: true },
    { name: 'loja', hasClaudeConfig: true },
    { name: 'painel-de-vendas', hasClaudeConfig: true },
    { name: 'rascunhos' },
  ],
  '/home/dev/projetos/estoque': [{ name: 'docs' }, { name: 'src' }],
  '/home/dev/projetos/loja': [{ name: 'docs' }, { name: 'src' }],
  '/home/dev/projetos/painel-de-vendas': [{ name: 'apps' }, { name: 'docs' }, { name: 'packages' }],
};

function parentOf(path: string): string | null {
  if (path === '/') return null;
  const parent = path.slice(0, path.lastIndexOf('/'));
  return parent === '' ? '/' : parent;
}

export function demoDirectoryListing(path: string | null): DirectoryListing {
  const folder = path ?? DEMO_HOME;
  const prefix = folder === '/' ? '' : folder;
  return {
    path: folder,
    parent: parentOf(folder),
    entries: (FOLDERS[folder] ?? []).map((entry) => ({
      name: entry.name,
      path: `${prefix}/${entry.name}`,
      hasClaudeConfig: entry.hasClaudeConfig === true,
    })),
  };
}
