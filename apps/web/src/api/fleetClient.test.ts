import { describe, expect, it, vi } from 'vitest';
import { envelopes, FIXTURE_TIME } from '../testing/fixtures.ts';
import { createFleetClient, type FleetTransport } from './fleetClient.ts';

const STATUS = {
  state: 'installed',
  settingsFile: '/s.json',
  settingsFileExists: true,
  fingerprint: 'abc',
  hooks: [],
  adds: '{}',
  otherHooks: 0,
  rewritesLayout: false,
  secretFile: '/secret',
  backupDirectory: '/backups',
  hooksDisabled: false,
  claudeVersion: null,
  oldestClaudeVersion: '2.1.332',
  claudeVersionSupported: null,
  lastBackup: null,
  lastEventAt: null,
};

function transport(answer: unknown) {
  const getJson = vi.fn<FleetTransport['getJson']>().mockResolvedValue(answer);
  const post = vi
    .fn<FleetTransport['post']>()
    .mockImplementation(() => Promise.resolve(new Response(JSON.stringify(answer ?? null))));
  return { getJson, post, client: createFleetClient({ getJson, post }) };
}

describe('fleet commands and queries', () => {
  it.each([
    ['observation', STATUS, '/observation', (c) => c.observation()],
    [
      'heavy work',
      { commands: [], problem: null },
      '/projects/a%2Fb/heavy-work',
      (c) => c.heavyWork('a/b'),
    ],
    [
      'worktrees',
      { available: false, worktrees: [], canPrune: false },
      '/projects/p1/worktrees',
      (c) => c.worktrees('p1'),
    ],
  ] as [string, unknown, string, (c: ReturnType<typeof createFleetClient>) => Promise<unknown>][])(
    '%s is read from its address',
    async (_what, answer, path, call) => {
      const { client, getJson } = transport(answer);
      expect(await call(client)).toEqual(answer);
      expect(getJson).toHaveBeenCalledWith(path);
    },
  );

  it.each([
    [
      'installing',
      STATUS,
      '/observation/install',
      { fingerprint: 'abc' },
      (c) => c.installObservation('abc'),
    ],
    [
      'undoing',
      STATUS,
      '/observation/uninstall',
      { fingerprint: 'abc' },
      (c) => c.uninstallObservation('abc'),
    ],
    [
      'resuming',
      { requestId: 'r1', sessionId: 's1' },
      '/sessions/s1/resume',
      undefined,
      (c) => c.resumeSession('s1'),
    ],
    ['leaving the line', undefined, '/requests/r1/leave-line', undefined, (c) => c.leaveLine('r1')],
    [
      'the plan',
      { applied: false, decisions: [] },
      '/projects/p1/worktrees/prune-plan',
      undefined,
      (c) => c.prunePlan('p1'),
    ],
    [
      'the cleaning',
      { applied: true, decisions: [] },
      '/projects/p1/worktrees/prune',
      { paths: ['/w'] },
      (c) => c.prune('p1', ['/w']),
    ],
    [
      'a session in a worktree',
      { sessionId: 's1' },
      '/projects/p1/sessions',
      { worktree: '/w' },
      (c) => c.openSession('p1', '/w'),
    ],
  ] as [
    string,
    unknown,
    string,
    unknown,
    (c: ReturnType<typeof createFleetClient>) => Promise<unknown>,
  ][])('%s is sent to its address', async (_what, answer, path, body, call) => {
    const { client, post } = transport(answer);
    expect(await call(client)).toEqual(answer);
    const [sentTo, sentBody] = post.mock.calls[0]!;
    expect({ sentTo, sentBody }).toEqual({ sentTo: path, sentBody: body });
  });

  it('an answer outside the contract is refused', async () => {
    const { client } = transport({ state: 'maybe' });
    await expect(client.observation()).rejects.toThrow();
  });

  it('an event of a terminal conversation this version does not know is dropped', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const [known] = envelopes([
      {
        type: 'session.notice',
        payload: { sessionId: 't1', code: 'history_imported', level: 'info', text: '1/1' },
      },
    ]);
    const { client } = transport({
      events: [known, { id: 2, at: FIXTURE_TIME, stream: 'x', type: 'future.event', payload: {} }],
    });
    expect(await client.terminalEvents('t1')).toEqual([known]);
    warn.mockRestore();
  });
});
