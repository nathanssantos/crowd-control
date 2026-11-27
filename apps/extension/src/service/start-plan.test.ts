import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { claimStart, releaseStart, START_LOCK_FILE } from './start-lock.ts';
import {
  machineView,
  type MachineView,
  nodeMissing,
  repositoryOf,
  startPlanOf,
} from './start-plan.ts';

const REPO = '/repos/crowd-control';
const NVM = '/home/someone/.nvm';

function machine(
  overrides: Partial<MachineView> & { files?: Record<string, string> } = {},
): MachineView {
  const files = overrides.files ?? {
    [`${REPO}/bin/crowd-control`]: '',
    [`${REPO}/.nvmrc`]: '24.18.0\n',
    [`${NVM}/versions/node/v24.18.0/bin/node`]: '',
  };
  return {
    exists: (path) => Object.hasOwn(files, path),
    readText: (path) => files[path] ?? null,
    nodeVersionOnPath: () => null,
    nvmDirectory: NVM,
    ...overrides,
  };
}

const INPUT = {
  commandSetting: '',
  repositorySetting: '',
  packagedRepository: REPO,
  extensionPath: '/home/someone/.vscode/extensions/crowd-control',
};

describe('how the service starts', () => {
  it('runs the command of the setting as given', () => {
    expect(startPlanOf({ ...INPUT, commandSetting: ' my-service ', machine: machine() })).toEqual({
      kind: 'command',
      command: 'my-service',
    });
  });

  it('runs the launcher of the checkout the package was made from', () => {
    expect(startPlanOf({ ...INPUT, machine: machine() })).toEqual({
      kind: 'command',
      command: "'/repos/crowd-control/bin/crowd-control'",
    });
  });

  it('prefers the checkout of the setting, then the packaged one, then the one the extension runs from', () => {
    const files = {
      '/other/bin/crowd-control': '',
      [`${REPO}/bin/crowd-control`]: '',
      '/dev/repo/bin/crowd-control': '',
    };
    const view = machine({ files });
    expect(repositoryOf({ ...INPUT, repositorySetting: '/other', machine: view })).toBe('/other');
    expect(repositoryOf({ ...INPUT, machine: view })).toBe(REPO);
    expect(
      repositoryOf({
        ...INPUT,
        packagedRepository: null,
        extensionPath: '/dev/repo/apps/extension',
        machine: view,
      }),
    ).toBe('/dev/repo');
    expect(repositoryOf({ ...INPUT, repositorySetting: '/missing', machine: view })).toBe(REPO);
  });

  it('has no command without a checkout', () => {
    expect(
      startPlanOf({ ...INPUT, packagedRepository: null, machine: machine({ files: {} }) }),
    ).toEqual({
      kind: 'no_command',
    });
  });

  it('finds Node in the nvm folder, or on the PATH in the same version, like bin/crowd-control', () => {
    const withoutNvm = { [`${REPO}/bin/crowd-control`]: '', [`${REPO}/.nvmrc`]: '24.18.0' };
    expect(nodeMissing(REPO, machine())).toBeNull();
    expect(
      nodeMissing(REPO, machine({ files: withoutNvm, nodeVersionOnPath: () => 'v24.18.0\n' })),
    ).toBeNull();
    expect(
      nodeMissing(REPO, machine({ files: withoutNvm, nodeVersionOnPath: () => 'v22.17.0' })),
    ).toBe('24.18.0');
    expect(nodeMissing(REPO, machine({ files: withoutNvm }))).toBe('24.18.0');
    expect(nodeMissing(REPO, machine({ files: { [`${REPO}/bin/crowd-control`]: '' } }))).toBeNull();
  });

  it('says which Node is missing instead of starting', () => {
    const files = { [`${REPO}/bin/crowd-control`]: '', [`${REPO}/.nvmrc`]: '24.18.0' };
    expect(startPlanOf({ ...INPUT, machine: machine({ files }) })).toEqual({
      kind: 'no_node',
      wanted: '24.18.0',
    });
  });

  it('looks at the real machine through files, the PATH and NVM_DIR', () => {
    const folder = mkdtempSync(join(tmpdir(), 'crowd-control-machine-'));
    writeFileSync(join(folder, '.nvmrc'), '24.18.0\n');
    const view = machineView({ NVM_DIR: '/custom/nvm' });
    expect(view.nvmDirectory).toBe('/custom/nvm');
    expect(view.exists(join(folder, '.nvmrc'))).toBe(true);
    expect(view.readText(join(folder, '.nvmrc'))).toBe('24.18.0\n');
    expect(view.readText(join(folder, 'missing'))).toBeNull();
    expect(view.nodeVersionOnPath()).toMatch(/^v\d+\./u);
    expect(machineView({}).nvmDirectory).toMatch(/\.nvm$/u);
  });

  it('reads no Node version when node is not on the PATH', () => {
    const previous = process.env.PATH;
    process.env.PATH = '/nowhere';
    try {
      expect(machineView({}).nodeVersionOnPath()).toBeNull();
    } finally {
      process.env.PATH = previous;
    }
  });
});

describe('one start at a time', () => {
  const NOW = new Date('2026-11-27T15:00:00.000Z');
  const alive = (pid: number) => pid !== 999;
  const as = (pid: number) => ({ pid, now: () => NOW, isAlive: alive });

  function folder(): string {
    return join(mkdtempSync(join(tmpdir(), 'crowd-control-lock-')), 'home');
  }

  it('lets one window claim the start while the other waits', () => {
    const home = folder();
    expect(claimStart(home, as(10))).toBe(true);
    expect(claimStart(home, as(20))).toBe(false);
    releaseStart(home, 20);
    expect(claimStart(home, as(20))).toBe(false);
    releaseStart(home, 10);
    expect(claimStart(home, as(20))).toBe(true);
  });

  it('takes over a lock left by a process that died, by an old start, or a broken file', () => {
    const home = folder();
    expect(claimStart(home, as(999))).toBe(true);
    expect(claimStart(home, as(20))).toBe(true);
    const old = folder();
    claimStart(old, { pid: 10, now: () => new Date('2026-11-27T14:58:00.000Z'), isAlive: alive });
    expect(claimStart(old, as(20))).toBe(true);
    const broken = folder();
    mkdirSync(broken, { recursive: true });
    writeFileSync(join(broken, START_LOCK_FILE), '{');
    expect(claimStart(broken, as(20))).toBe(true);
  });
});
