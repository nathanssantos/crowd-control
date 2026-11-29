import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createScriptedProbe, SCRIPTED_LOGIN_FILE, SCRIPTED_USAGE_FILE } from './scripted-probe.ts';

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

  it('reads the use a test set for an account, and for the machine in its own folder', async () => {
    const machine = mkdtempSync(join(tmpdir(), 'crowd-control-scripted-'));
    const other = mkdtempSync(join(tmpdir(), 'crowd-control-scripted-'));
    writeFileSync(join(other, SCRIPTED_LOGIN_FILE), '');
    writeFileSync(join(machine, SCRIPTED_USAGE_FILE), '{"five_hour":0.95,"seven_day":"x"}');
    writeFileSync(join(other, SCRIPTED_USAGE_FILE), '{"seven_day":1}');
    const probe = createScriptedProbe(() => NOW, machine);
    expect((await probe.inspect(null)).windows?.map((each) => each.utilization)).toEqual([
      0.95, 0.18, 0.64,
    ]);
    expect((await probe.inspect(other)).windows?.map((each) => each.utilization)).toEqual([
      0.07, 1, 0.64,
    ]);
  });

  it('ignores a use file that is broken or not an object', async () => {
    const machine = mkdtempSync(join(tmpdir(), 'crowd-control-scripted-'));
    const probe = createScriptedProbe(() => NOW, machine);
    writeFileSync(join(machine, SCRIPTED_USAGE_FILE), '{');
    expect((await probe.inspect(null)).windows?.[0]?.utilization).toBeCloseTo(0.42);
    writeFileSync(join(machine, SCRIPTED_USAGE_FILE), '7');
    expect((await probe.inspect(null)).windows?.[0]?.utilization).toBeCloseTo(0.42);
    expect(
      (await createScriptedProbe(() => NOW).inspect(null)).windows?.[0]?.utilization,
    ).toBeCloseTo(0.42);
  });
});
