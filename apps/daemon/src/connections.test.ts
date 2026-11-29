import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createConnections } from './connections.ts';
import { createSetupBridge } from './setup-bridge.ts';
import { SetupCheckFailed } from './setup-check.ts';
import { shopProject } from './testing/shop-project.ts';
import { pythonRunner, type RunPython } from './skill-files.ts';

const CHECKED_AT = '2026-11-25T12:00:00.000Z';
const realPython = pythonRunner('python3');

function connections(run: RunPython = realPython) {
  return createConnections({
    bridge: createSetupBridge({ run, personalSkillsDirectory: '/no-personal-skills' }),
    run,
    personalSkillsDirectory: '/no-personal-skills',
    now: () => new Date(CHECKED_AT),
  });
}

function collecting(answer: unknown): RunPython {
  return (argumentsList, options) =>
    argumentsList[0]?.endsWith('collect.py')
      ? Promise.resolve(JSON.stringify(answer))
      : realPython(argumentsList, options);
}

describe('the connections of a project', () => {
  it('each source says whether it answers, failed or is not configured', async () => {
    const path = shopProject();
    const response = await connections().check(path);
    expect(response).toMatchObject({ available: true, checkedAt: CHECKED_AT });
    expect(response.connections).toEqual([
      { source: 'code', provider: 'github', state: 'ok', message: null, fix: null },
      { source: 'tasks', provider: 'board', state: 'ok', message: null, fix: null },
      {
        source: 'time_tracking',
        provider: null,
        state: 'not_configured',
        message: null,
        fix: null,
      },
      {
        source: 'design',
        provider: 'canvas',
        state: 'error',
        message: 'sem credencial para o provedor de design',
        fix: { kind: 'missing_key', key: 'DESIGN_API_KEY' },
      },
    ]);
  });

  it('a key written afterwards connects the source on the next check', async () => {
    const path = shopProject();
    const reader = connections();
    await reader.check(path);
    writeFileSync(join(path, '.env.local'), 'DESIGN_API_KEY=abc\n');
    const { connections: after } = await reader.check(path);
    expect(after.find((connection) => connection.source === 'design')).toMatchObject({
      state: 'ok',
      fix: null,
    });
  });

  it('a credential the service refused asks for the key again', async () => {
    const path = shopProject();
    writeFileSync(join(path, '.env.local'), 'BOARD_API_TOKEN=abc\n');
    const { connections: found } = await connections(
      collecting({ tasks: { error: 'HTTP 401 — Unauthorized' } }),
    ).check(path);
    expect(found[1]).toMatchObject({
      state: 'error',
      fix: { kind: 'refused_key', key: 'BOARD_API_TOKEN' },
    });
  });

  it('a certificate the python refuses points at the python, not at the key', async () => {
    const path = shopProject();
    const { connections: found } = await connections(
      collecting({
        tasks: { error: 'URLError: [SSL: CERTIFICATE_VERIFY_FAILED] certificate verify failed' },
      }),
    ).check(path);
    expect(found[1]?.fix).toEqual({ kind: 'certificate' });
  });

  it('an error never carries the credentials of an address', async () => {
    const path = shopProject();
    const { connections: found } = await connections(
      collecting({
        code: { error: 'failed on https://user:pass-77@host.test/api?access_token=tok-88' },
      }),
    ).check(path);
    expect(found[0]?.message).toBe('failed on https://host.test/api');
  });

  it('opening the screen shows the last check without running another', async () => {
    const path = shopProject();
    const reader = connections();
    expect(reader.latest(path)).toEqual({ available: true, checkedAt: null, connections: [] });
    const checked = await reader.check(path);
    expect(reader.latest(path)).toEqual(checked);
  });

  it('two checks at once run the collection once', async () => {
    const path = shopProject();
    let collections = 0;
    const reader = connections((argumentsList, options) => {
      if (argumentsList[0]?.endsWith('collect.py')) collections += 1;
      return realPython(argumentsList, options);
    });
    await Promise.all([reader.check(path), reader.check(path)]);
    expect(collections).toBe(1);
  });

  it('a project without an adapter has no connections', async () => {
    const path = shopProject({ adapter: null });
    expect(await connections().check(path)).toMatchObject({ available: false });
  });

  it('a collection that breaks is a failure, never every source unconfigured', async () => {
    const path = shopProject();
    writeFileSync(join(path, '.claude', 'collect-broken'), '');
    await expect(connections().check(path)).rejects.toBeInstanceOf(SetupCheckFailed);
  });
});
