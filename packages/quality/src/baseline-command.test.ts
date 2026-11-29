import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BASELINE_FOLDER, BASELINE_USAGE, runBaselineCommand } from './baseline-command.ts';

const REPORT = 'voice/ruff.json';
const COMPLEX = {
  code: 'C901',
  filename: 'src/main.py',
  message: '`handle` is too complex (24 > 14)',
};
const COMPLEX_KEY = 'C901|voice/src/main.py|`handle` is too complex (24 > 14)';

function repository(report: unknown[], baseline?: unknown): string {
  const root = mkdtempSync(join(tmpdir(), 'quality-baseline-'));
  mkdirSync(join(root, 'voice'), { recursive: true });
  mkdirSync(join(root, BASELINE_FOLDER), { recursive: true });
  writeFileSync(join(root, REPORT), JSON.stringify(report));
  if (baseline !== undefined) {
    writeFileSync(join(root, BASELINE_FOLDER, 'python.json'), JSON.stringify(baseline));
  }
  return root;
}

function run(root: string, command: string) {
  return runBaselineCommand({ root, args: [command, 'python', 'ruff', 'voice', REPORT] });
}

function savedBaseline(root: string): unknown {
  return JSON.parse(readFileSync(join(root, BASELINE_FOLDER, 'python.json'), 'utf8'));
}

describe('baseline command', () => {
  it('check passes when every finding is accepted with a reason', () => {
    const root = repository([COMPLEX], {
      reasons: { C901: 'split later' },
      findings: [COMPLEX_KEY],
    });
    expect(run(root, 'baseline-check')).toEqual({
      exitCode: 0,
      lines: ['python: 1 findings, all accepted in the baseline.'],
    });
  });

  it('check fails on a finding no baseline accepts, even without a baseline file', () => {
    expect(run(repository([COMPLEX]), 'baseline-check')).toEqual({
      exitCode: 1,
      lines: ['python: new: voice/src/main.py C901 `handle` is too complex (24 > 14)'],
    });
  });

  it('accept writes every finding, keeps the reasons, and the check then asks for the missing ones', () => {
    const root = repository([COMPLEX], { reasons: {}, findings: [] });
    expect(run(root, 'baseline-accept').exitCode).toBe(0);
    expect(savedBaseline(root)).toEqual({ reasons: {}, findings: [COMPLEX_KEY] });
    expect(run(root, 'baseline-check')).toEqual({
      exitCode: 1,
      lines: ['python: accepted without a reason: C901'],
    });
  });

  it('shrink drops a fixed finding and its reason', () => {
    const root = repository([], { reasons: { C901: 'split later' }, findings: [COMPLEX_KEY] });
    expect(run(root, 'baseline-shrink')).toEqual({
      exitCode: 0,
      lines: ['python: baseline holds 0 findings.'],
    });
    expect(savedBaseline(root)).toEqual({ reasons: {}, findings: [] });
  });

  it('shrink refuses a new finding and leaves the file alone', () => {
    const root = repository([COMPLEX], { reasons: {}, findings: [] });
    expect(run(root, 'baseline-shrink').exitCode).toBe(1);
    expect(savedBaseline(root)).toEqual({ reasons: {}, findings: [] });
  });

  it.each([
    [['baseline-check', 'python', 'eslint', 'voice', REPORT]],
    [['baseline-check', 'python', 'ruff']],
    [['baseline-unknown', 'python', 'ruff', 'voice', REPORT]],
  ])('prints the usage for %j', (args) => {
    expect(runBaselineCommand({ root: repository([]), args })).toEqual({
      exitCode: 1,
      lines: [BASELINE_USAGE],
    });
  });
});
