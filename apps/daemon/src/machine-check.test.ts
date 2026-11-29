import { chmodSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createMachineChecker, locate, type RunProgram } from './machine-check.ts';

const CHECKED_AT = '2026-11-25T12:00:00.000Z';

function folder(): string {
  return realpathSync(mkdtempSync(join(tmpdir(), 'crowd-control-machine-')));
}

function program(directory: string, name: string): string {
  const path = join(directory, name);
  writeFileSync(path, '#!/bin/sh\n');
  chmodSync(path, 0o755);
  return path;
}

function checker(options: {
  bin: string;
  projects?: string;
  pythonVersion?: string;
  pythonInUse?: string;
  claudeOutput?: string;
  asked?: string[];
}) {
  const run: RunProgram = (file, argumentsList) => {
    options.asked?.push(file);
    if (file.endsWith('claude')) {
      return Promise.resolve(options.claudeOutput ?? '2.1.332 (Claude Code)\n');
    }
    if (argumentsList.includes('-c') && file.startsWith(options.bin)) {
      const version = options.pythonVersion ?? '3.12.4';
      return Promise.resolve(JSON.stringify({ path: file, version }));
    }
    return Promise.resolve(null);
  };
  return createMachineChecker({
    run,
    searchPath: () => `${options.bin}:relative/folder`,
    pythonInUse: () => options.pythonInUse ?? 'python3',
    projectsFolder: () => ({ path: options.projects ?? options.bin, chosen: false }),
    now: () => new Date(CHECKED_AT),
    platform: 'darwin',
  });
}

describe('the check of the machine', () => {
  it('finds Claude Code and the python of the skills, with their versions', async () => {
    const bin = folder();
    const claude = program(bin, 'claude');
    const python = program(bin, 'python3');
    const check = await checker({ bin }).check();
    expect(check).toMatchObject({
      checkedAt: CHECKED_AT,
      claudeCode: { path: claude, version: '2.1.332' },
      python: {
        inUse: 'python3',
        found: { path: python, version: '3.12.4', supported: true },
      },
    });
  });

  it('reads the version where it starts, even after a long run of digits', async () => {
    const bin = folder();
    program(bin, 'claude');
    const digits = '9'.repeat(50_000);
    const check = await checker({
      bin,
      claudeOutput: `build ${digits} 2.1.333 (Claude Code)`,
    }).check();
    expect(check.claudeCode.version).toBe('2.1.333');
  });

  it('a machine without them says so instead of failing', async () => {
    const check = await checker({ bin: folder() }).check();
    expect(check.claudeCode).toEqual({ path: null, version: null });
    expect(check.python.found).toBeNull();
  });

  it('a python too old for the skills is shown as such and cannot be chosen', async () => {
    const bin = folder();
    const python = program(bin, 'python3');
    const machine = checker({ bin, pythonVersion: '3.8.18' });
    expect((await machine.check()).python.found).toMatchObject({ supported: false });
    await expect(machine.acceptPython(python)).rejects.toThrow(/too old/);
  });

  it('only a python the panel found can be chosen', async () => {
    const bin = folder();
    const python = program(bin, 'python3');
    const machine = checker({ bin });
    await expect(machine.acceptPython(python)).resolves.toBe(python);
    await expect(machine.acceptPython('/tmp/evil')).rejects.toThrow(/not one the panel found/);
  });

  it('the python of the system is never run without the developer tools, which would open a dialog', async () => {
    const asked: string[] = [];
    await checker({ bin: folder(), asked }).check();
    expect(asked).toContain('xcode-select');
    expect(asked).not.toContain('/usr/bin/python3');
  });

  it('the projects folder lists the folders that have a team adapter', async () => {
    const projects = folder();
    mkdirSync(join(projects, 'shop', '.claude'), { recursive: true });
    writeFileSync(join(projects, 'shop', '.claude', 'projeto.json'), '{}');
    mkdirSync(join(projects, 'notes'));
    const check = await checker({ bin: folder(), projects }).check();
    expect(check.adaptedProjects).toEqual([{ name: 'shop', path: join(projects, 'shop') }]);
  });

  it('a projects folder that does not exist is refused', () => {
    const machine = checker({ bin: folder() });
    expect(() => machine.acceptProjectsFolder('/nowhere/at/all')).toThrow(/does not exist/);
    expect(() => machine.acceptProjectsFolder('relative')).toThrow(/does not exist/);
  });
});

describe('finding a program', () => {
  it('a relative folder of the search path is not trusted', () => {
    expect(locate('claude', '.:bin')).toBeNull();
  });
});
