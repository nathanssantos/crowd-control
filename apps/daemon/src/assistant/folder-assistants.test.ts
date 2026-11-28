import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { folderAssistants } from './folder-assistants.ts';

function folderWith(
  file: string | null,
  text = '---\nname: Oficina\nhonestidade: 90\nhumor: 75\n---\n',
) {
  const folder = mkdtempSync(join(tmpdir(), 'folder-assistant-'));
  if (file !== null) {
    mkdirSync(join(folder, '.claude'), { recursive: true });
    writeFileSync(join(folder, '.claude', file), text);
  }
  return folder;
}

describe('the assistants of the known folders', () => {
  it('the projects folder always has one, and a project has one only when its file exists', () => {
    const projectsFolder = folderWith(null);
    const oficina = folderWith('assistant.md');
    const loja = folderWith(null);
    expect(
      folderAssistants({
        projectsFolder,
        rootName: 'Mestre',
        projects: [
          { id: 'p1', path: oficina },
          { id: 'p2', path: loja },
        ],
      }),
    ).toEqual([
      { id: 'root', name: 'Mestre', folder: projectsFolder },
      { id: 'p1', name: 'Oficina', folder: oficina },
    ]);
  });

  it('the local file counts too, a file with no name takes the folder name, and a broken one still counts', () => {
    const local = folderWith('assistant.local.md');
    const unnamed = folderWith('assistant.md', '---\nhonestidade: 90\nhumor: 75\n---\n');
    const broken = folderWith('assistant.md', 'sem cabeçalho');
    const names = folderAssistants({
      projectsFolder: '/nenhum',
      rootName: 'Mestre',
      projects: [
        { id: 'a', path: local },
        { id: 'b', path: unnamed },
        { id: 'c', path: broken },
      ],
    }).map((each) => each.name);
    expect(names).toEqual([
      'Mestre',
      'Oficina',
      expect.stringMatching(/^folder-assistant-/),
      expect.stringMatching(/^folder-assistant-/),
    ]);
  });

  it('a project that is the projects folder itself is the root, not a second assistant', () => {
    const projectsFolder = folderWith('assistant.md');
    expect(
      folderAssistants({
        projectsFolder,
        rootName: 'Mestre',
        projects: [{ id: 'p', path: projectsFolder }],
      }),
    ).toHaveLength(1);
  });
});
