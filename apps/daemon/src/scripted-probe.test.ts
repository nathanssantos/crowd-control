import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createScriptedProbe, SCRIPTED_LOGIN_FILE } from './scripted-probe.ts';

const NOW = new Date('2026-11-25T12:00:00.000Z');

describe('the simulated account probe', () => {
  it('the login of the machine is a company account with its usage', async () => {
    expect(await createScriptedProbe(() => NOW).inspect(null)).toEqual({
      account: {
        organization: 'Scripted company',
        plan: 'team',
        email: 'person@company.test',
        authentication: null,
      },
      windows: [
        {
          limitType: 'five_hour',
          label: null,
          utilization: 0.42,
          resetsAt: '2026-11-25T13:00:00.000Z',
        },
        {
          limitType: 'seven_day',
          label: null,
          utilization: 0.18,
          resetsAt: '2026-11-25T13:00:00.000Z',
        },
        {
          limitType: 'model:Opus',
          label: 'Opus',
          utilization: 0.64,
          resetsAt: '2026-11-25T13:00:00.000Z',
        },
      ],
    });
  });

  it('a folder counts as signed in only after the fake login leaves its mark there', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'crowd-control-scripted-'));
    const probe = createScriptedProbe(() => NOW);
    expect(await probe.inspect(folder)).toEqual({ account: null, windows: null });
    writeFileSync(join(folder, SCRIPTED_LOGIN_FILE), '');
    expect(await probe.inspect(folder)).toMatchObject({
      account: { plan: 'max', email: 'person@home.test' },
      windows: [{ limitType: 'five_hour', utilization: 0.07 }, {}, {}],
    });
  });
});
