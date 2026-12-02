import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';

export const ASSISTANT_WINDOW_FILE = 'assistant-window.json';

const OWNER_ONLY_FILE = 0o600;
const OWNER_ONLY_DIRECTORY = 0o700;
const FORMAT_VERSION = 1;

const fileSchema = z.object({
  version: z.literal(FORMAT_VERSION),
  shown: z.boolean(),
});

export interface WindowMemory {
  shown: () => boolean;
  keep: (shown: boolean) => void;
}

function readShown(file: string): boolean {
  if (!existsSync(file)) return false;
  try {
    const parsed = fileSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
    return parsed.success && parsed.data.shown;
  } catch {
    return false;
  }
}

function writeShown(file: string, shown: boolean): void {
  mkdirSync(dirname(file), { recursive: true, mode: OWNER_ONLY_DIRECTORY });
  const draft = `${file}.next`;
  writeFileSync(draft, `${JSON.stringify({ version: FORMAT_VERSION, shown })}\n`, {
    mode: OWNER_ONLY_FILE,
  });
  chmodSync(draft, OWNER_ONLY_FILE);
  renameSync(draft, file);
}

export function createWindowMemory(parts: { dataDirectory: string }): WindowMemory {
  const file = join(parts.dataDirectory, ASSISTANT_WINDOW_FILE);
  let shown = readShown(file);
  return {
    shown: () => shown,
    keep: (next) => {
      if (next === shown && existsSync(file)) return;
      shown = next;
      writeShown(file, next);
    },
  };
}
