import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  presenceFilePath,
  presenceOfText,
  readClaudePresence,
  runsNoTurn,
} from './claude-presence.ts';

const SESSION_ID = 'deffc101-2c16-4ed3-b481-305040762699';
const PID = 31269;

const PRESENCE_FILE = {
  pid: PID,
  sessionId: SESSION_ID,
  cwd: '/Users/person/dev/shop',
  startedAt: 1796215477859,
  procStart: 'Wed Dec  2 12:44:37 2026',
  version: '2.1.334',
  peerProtocol: 1,
  peerFeatures: ['notify_idle', 'reply_across_default_dirs', 'artifact_yield'],
  kind: 'interactive',
  entrypoint: 'cli',
  pidDomain: 'darwin',
  asksForConvertedSkills: false,
  name: 'shop-b2',
  nameSource: 'derived',
  nameSince: 1796215477859,
  status: 'shell',
  updatedAt: 1796237943602,
  statusUpdatedAt: 1796237943602,
};

describe('the presence Claude Code writes for each running session', () => {
  it('gives the status and the moment it changed, from the file of that session', () => {
    expect(presenceOfText(JSON.stringify(PRESENCE_FILE), SESSION_ID)).toEqual({
      status: 'shell',
      changedAt: 1796237943602,
    });
  });

  it('is nothing for another session, a file without a status, or a broken file', () => {
    expect(presenceOfText(JSON.stringify(PRESENCE_FILE), 'another-session')).toBeNull();
    expect(
      presenceOfText(JSON.stringify({ ...PRESENCE_FILE, status: undefined }), SESSION_ID),
    ).toBeNull();
    expect(presenceOfText('{"pid":', SESSION_ID)).toBeNull();
  });

  it('is read from the sessions folder of the config directory, by the process id', () => {
    const configDirectory = mkdtempSync(join(tmpdir(), 'claude-presence-'));
    const place = { configDirectory, pid: PID, sessionId: SESSION_ID };
    expect(readClaudePresence(place)).toBeNull();
    mkdirSync(join(configDirectory, 'sessions'));
    writeFileSync(presenceFilePath(place), JSON.stringify({ ...PRESENCE_FILE, status: 'busy' }));
    expect(presenceFilePath(place)).toBe(join(configDirectory, 'sessions', '31269.json'));
    expect(readClaudePresence(place)).toEqual({ status: 'busy', changedAt: 1796237943602 });
  });

  it('runs no turn when idle, or idle with only a background shell left', () => {
    const at = (status: string) => ({ status, changedAt: 0 });
    expect(runsNoTurn(at('idle'))).toBe(true);
    expect(runsNoTurn(at('shell'))).toBe(true);
    expect(runsNoTurn(at('busy'))).toBe(false);
    expect(runsNoTurn(at('waiting'))).toBe(false);
    expect(runsNoTurn(at('something new'))).toBe(false);
  });
});
