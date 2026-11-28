import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { readPersona } from '@crowd-control/assistant-runtime';
import {
  ASSISTANT_FILE,
  ASSISTANT_FILE_FOLDER,
  ASSISTANT_LOCAL_FILE,
  type FolderAssistant,
  ROOT_ASSISTANT_ID,
} from '@crowd-control/protocol';

export function assistantFileIn(folder: string): string | null {
  for (const name of [ASSISTANT_LOCAL_FILE, ASSISTANT_FILE]) {
    const file = join(folder, ASSISTANT_FILE_FOLDER, name);
    if (existsSync(file)) return file;
  }
  return null;
}

function nameIn(file: string): string | null {
  try {
    const reading = readPersona(readFileSync(file, 'utf8'));
    return reading.ok ? (reading.persona.identity.name ?? null) : null;
  } catch {
    return null;
  }
}

export function folderAssistants(options: {
  projectsFolder: string;
  rootName: string;
  projects: readonly { id: string; path: string }[];
}): FolderAssistant[] {
  const root: FolderAssistant = {
    id: ROOT_ASSISTANT_ID,
    name: options.rootName,
    folder: options.projectsFolder,
  };
  const own = options.projects.flatMap((project): FolderAssistant[] => {
    if (project.path === options.projectsFolder) return [];
    const file = assistantFileIn(project.path);
    if (file === null) return [];
    return [{ id: project.id, name: nameIn(file) ?? basename(project.path), folder: project.path }];
  });
  return [root, ...own];
}
