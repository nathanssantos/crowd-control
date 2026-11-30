import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { EFFORT_LEVELS } from '@crowd-control/protocol';
import { z } from 'zod';
import { sameFolder } from '../same-folder.ts';

export const PROJECT_CHOICES_FILE = 'project-choices.json';

const OWNER_ONLY_FILE = 0o600;
const OWNER_ONLY_DIRECTORY = 0o700;
const FORMAT_VERSION = 1;

const projectChoiceSchema = z.object({
  folder: z.string().min(1),
  voice: z.string().min(1).optional(),
  model: z.string().min(1).optional(),
  effort: z.enum(EFFORT_LEVELS).nullable().optional(),
});

const fileSchema = z.object({
  version: z.literal(FORMAT_VERSION),
  projects: z.array(projectChoiceSchema),
});

export type ProjectChoice = z.infer<typeof projectChoiceSchema>;
export type ProjectChoicePatch = Omit<ProjectChoice, 'folder'>;

export interface ProjectChoices {
  of: (folder: string) => ProjectChoice | null;
  choose: (folder: string, patch: ProjectChoicePatch) => void;
}

function readSaved(file: string): ProjectChoice[] {
  if (!existsSync(file)) return [];
  try {
    const parsed = fileSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
    return parsed.success ? parsed.data.projects : [];
  } catch {
    return [];
  }
}

function writeSaved(file: string, projects: ProjectChoice[]): void {
  mkdirSync(dirname(file), { recursive: true, mode: OWNER_ONLY_DIRECTORY });
  const draft = `${file}.next`;
  const text = `${JSON.stringify({ version: FORMAT_VERSION, projects }, null, 2)}\n`;
  writeFileSync(draft, text, { mode: OWNER_ONLY_FILE });
  chmodSync(draft, OWNER_ONLY_FILE);
  renameSync(draft, file);
}

export function createProjectChoices(parts: { dataDirectory: string }): ProjectChoices {
  const file = join(parts.dataDirectory, PROJECT_CHOICES_FILE);
  let projects = readSaved(file);
  const of = (folder: string) => projects.find((each) => sameFolder(each.folder, folder)) ?? null;
  return {
    of,
    choose: (folder, patch) => {
      const before = of(folder);
      const next: ProjectChoice = { ...before, ...patch, folder: before?.folder ?? folder };
      if (JSON.stringify(next) === JSON.stringify(before)) return;
      projects = [...projects.filter((each) => each !== before), next];
      writeSaved(file, projects);
    },
  };
}
