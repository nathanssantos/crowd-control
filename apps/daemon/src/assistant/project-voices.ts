import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { sameFolder } from '../assistant-brain/project-conversation.ts';

export const PROJECT_VOICES_FILE = 'project-voices.json';

const OWNER_ONLY_FILE = 0o600;
const OWNER_ONLY_DIRECTORY = 0o700;
const FORMAT_VERSION = 1;

const keptVoiceSchema = z.object({
  folder: z.string().min(1),
  voice: z.string().min(1),
});

const fileSchema = z.object({
  version: z.literal(FORMAT_VERSION),
  projects: z.array(keptVoiceSchema),
});

type KeptVoice = z.infer<typeof keptVoiceSchema>;

export interface ProjectVoices {
  voiceOf: (folder: string) => string | null;
  keep: (folder: string, voice: string) => void;
}

function readSaved(file: string): KeptVoice[] {
  if (!existsSync(file)) return [];
  try {
    const parsed = fileSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
    return parsed.success ? parsed.data.projects : [];
  } catch {
    return [];
  }
}

function writeSaved(file: string, projects: KeptVoice[]): void {
  mkdirSync(dirname(file), { recursive: true, mode: OWNER_ONLY_DIRECTORY });
  const draft = `${file}.next`;
  const text = `${JSON.stringify({ version: FORMAT_VERSION, projects }, null, 2)}\n`;
  writeFileSync(draft, text, { mode: OWNER_ONLY_FILE });
  chmodSync(draft, OWNER_ONLY_FILE);
  renameSync(draft, file);
}

export function createProjectVoices(parts: { dataDirectory: string }): ProjectVoices {
  const file = join(parts.dataDirectory, PROJECT_VOICES_FILE);
  let projects = readSaved(file);
  const entryOf = (folder: string) =>
    projects.find((each) => sameFolder(each.folder, folder)) ?? null;
  return {
    voiceOf: (folder) => entryOf(folder)?.voice ?? null,
    keep: (folder, voice) => {
      const before = entryOf(folder);
      if (before?.voice === voice) return;
      const kept = { folder: before?.folder ?? folder, voice };
      projects = [...projects.filter((each) => each !== before), kept];
      writeSaved(file, projects);
    },
  };
}
