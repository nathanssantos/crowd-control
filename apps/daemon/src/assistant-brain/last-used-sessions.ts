import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

export const LAST_USED_SESSIONS_FILE = 'project-conversation-last-used.json';

const OWNER_ONLY_FILE = 0o600;
const FORMAT_VERSION = 1;

const lastUsedSchema = z.object({
  folder: z.string().min(1),
  sessionId: z.string().min(1),
  usedAt: z.iso.datetime(),
});

const fileSchema = z.object({
  version: z.literal(FORMAT_VERSION),
  folders: z.array(lastUsedSchema),
});

export type LastUsedSession = z.infer<typeof lastUsedSchema>;

export interface LastUsedSessions {
  of: (folder: string) => LastUsedSession | null;
  remember: (used: LastUsedSession) => void;
}

function readSaved(file: string): LastUsedSession[] {
  if (!existsSync(file)) return [];
  try {
    const parsed = fileSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
    return parsed.success ? parsed.data.folders : [];
  } catch {
    return [];
  }
}

function writeSaved(file: string, folders: LastUsedSession[]): void {
  const draft = `${file}.next`;
  const text = `${JSON.stringify({ version: FORMAT_VERSION, folders }, null, 2)}\n`;
  writeFileSync(draft, text, { mode: OWNER_ONLY_FILE });
  chmodSync(draft, OWNER_ONLY_FILE);
  renameSync(draft, file);
}

export function createLastUsedSessions(parts: {
  dataDirectory: string;
  sameFolder: (left: string, right: string) => boolean;
}): LastUsedSessions {
  const file = join(parts.dataDirectory, LAST_USED_SESSIONS_FILE);
  let folders = readSaved(file);
  return {
    of: (folder) => folders.find((each) => parts.sameFolder(each.folder, folder)) ?? null,
    remember: (used) => {
      const before = folders.find((each) => parts.sameFolder(each.folder, used.folder));
      if (before?.sessionId === used.sessionId && before.usedAt === used.usedAt) return;
      folders = [...folders.filter((each) => each !== before), used];
      writeSaved(file, folders);
    },
  };
}
