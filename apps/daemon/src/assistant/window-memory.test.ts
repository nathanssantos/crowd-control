import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ASSISTANT_WINDOW_FILE, createWindowMemory } from './window-memory.ts';

const OWNER_ONLY_FILE = 0o600;

function folder(): string {
  return mkdtempSync(join(tmpdir(), 'cc-window-memory-'));
}

describe('the memory of whether the native window was shown', () => {
  it('starts hidden, keeps what it is told across a new start, owner-only', () => {
    const dataDirectory = folder();
    const memory = createWindowMemory({ dataDirectory });
    expect(memory.shown()).toBe(false);
    memory.keep(true);
    expect(createWindowMemory({ dataDirectory }).shown()).toBe(true);
    const file = join(dataDirectory, ASSISTANT_WINDOW_FILE);
    expect(statSync(file).mode & 0o777).toBe(OWNER_ONLY_FILE);
    memory.keep(false);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ version: 1, shown: false });
  });

  it('a broken or unknown file reads as hidden', () => {
    const broken = folder();
    writeFileSync(join(broken, ASSISTANT_WINDOW_FILE), '{not json');
    expect(createWindowMemory({ dataDirectory: broken }).shown()).toBe(false);
    const unknown = folder();
    writeFileSync(
      join(unknown, ASSISTANT_WINDOW_FILE),
      JSON.stringify({ version: 9, shown: true }),
    );
    expect(createWindowMemory({ dataDirectory: unknown }).shown()).toBe(false);
  });
});
