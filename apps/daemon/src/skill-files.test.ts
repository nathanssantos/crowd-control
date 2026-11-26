import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pythonRunner } from './skill-files.ts';

describe('running a script of a skill', () => {
  it('leaves no compiled cache in the folder of the skill it imports', async () => {
    const skill = mkdtempSync(join(tmpdir(), 'skill-'));
    mkdirSync(join(skill, 'lib'));
    writeFileSync(join(skill, 'lib', 'helper.py'), 'ANSWER = 42\n');
    writeFileSync(
      join(skill, 'run.py'),
      'import sys\nsys.path.insert(0, "lib")\nimport helper\nprint(helper.ANSWER)\n',
    );
    const run = pythonRunner('python3');
    const answer = await run([join(skill, 'run.py')], { cwd: skill, timeoutMs: 20_000 });
    expect(answer.trim()).toBe('42');
    expect(existsSync(join(skill, 'lib', '__pycache__'))).toBe(false);
  });

  it('also in isolated mode, which ignores the python environment variables', async () => {
    const skill = mkdtempSync(join(tmpdir(), 'skill-'));
    mkdirSync(join(skill, 'lib'));
    writeFileSync(join(skill, 'lib', 'helper.py'), 'ANSWER = 7\n');
    writeFileSync(
      join(skill, 'run.py'),
      'import os, sys\nsys.path.insert(0, os.path.join(os.path.dirname(__file__), "lib"))\nimport helper\nprint(helper.ANSWER)\n',
    );
    const run = pythonRunner('python3');
    const answer = await run(['-I', join(skill, 'run.py')], { cwd: skill, timeoutMs: 20_000 });
    expect(answer.trim()).toBe('7');
    expect(existsSync(join(skill, 'lib', '__pycache__'))).toBe(false);
  });
});
