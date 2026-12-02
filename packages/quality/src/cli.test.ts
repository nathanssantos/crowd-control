import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LICENCE_POLICY_FILE,
  PNPM_PRODUCTION_LICENCES_ARGS,
  productionLicencesFromPnpm,
  type PnpmRequest,
  type QualityProcess,
  RATCHETS_FILE,
  runFromProcess,
  runQuality,
} from './cli.ts';

const USAGE = [
  'Usage: quality licences | quality ratchet <name> <count> | quality record <name> <count>',
  'Usage: quality baseline-check|baseline-shrink|baseline-accept <name> <ruff|swiftlint|mypy|knip|jscpd> <folder the tool ran in> <report file>',
].join('\n');
const RECORDED_PNPM_LISTING = readFileSync(
  resolve(import.meta.dirname, '../fixtures/pnpm-licenses-prod.json'),
  'utf8',
);

function workspace(): string {
  const root = mkdtempSync(join(tmpdir(), 'quality-'));
  const write = (file: string, value: unknown) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), JSON.stringify(value));
  };
  write(LICENCE_POLICY_FILE, { allowed: ['MIT'], exceptions: [] });
  write(RATCHETS_FILE, { 'swift-warnings': { count: 5, accepts: 'old', why: 'pending' } });
  return root;
}

function run(root: string, args: string[], listing: unknown = { MIT: [] }) {
  return runQuality({ args, root, listProductionLicences: () => JSON.stringify(listing) });
}

function capturedProcess(argv: string[], env: Record<string, string | undefined>) {
  const out: string[] = [];
  const err: string[] = [];
  const running: QualityProcess = {
    argv,
    env,
    cwd: () => '/nowhere',
    stdout: { write: (text: string) => out.push(text) },
    stderr: { write: (text: string) => err.push(text) },
  };
  return { running, out, err };
}

describe('quality command', () => {
  it('licences passes when the listing follows the policy', () => {
    expect(run(workspace(), ['licences'], { MIT: [{ name: 'a', versions: ['1'] }] })).toEqual({
      exitCode: 0,
      lines: ['Every production dependency has an allowed licence.'],
    });
  });

  it('licences fails with each violation', () => {
    expect(run(workspace(), ['licences'], { 'GPL-3.0': [{ name: 'b', versions: ['2'] }] })).toEqual(
      { exitCode: 1, lines: ['b@2 uses GPL-3.0, which is not allowed.'] },
    );
  });

  it('ratchet holds at the recorded count and fails above it', () => {
    const root = workspace();
    expect(run(root, ['ratchet', 'swift-warnings', '5'])).toEqual({
      exitCode: 0,
      lines: ['swift-warnings holds at 5.'],
    });
    expect(run(root, ['ratchet', 'swift-warnings', '6']).exitCode).toBe(1);
  });

  it('record writes a lower count to the ratchet file', () => {
    const root = workspace();
    expect(run(root, ['record', 'swift-warnings', '3'])).toEqual({
      exitCode: 0,
      lines: ['swift-warnings recorded at 3.'],
    });
    expect(JSON.parse(readFileSync(join(root, RATCHETS_FILE), 'utf8'))).toEqual({
      'swift-warnings': { count: 3, accepts: 'old', why: 'pending' },
    });
  });

  it('record refuses a higher count and leaves the file as it was', () => {
    const root = workspace();
    expect(run(root, ['record', 'swift-warnings', '9'])).toEqual({
      exitCode: 1,
      lines: ['swift-warnings only goes down: 9 is above the recorded 5.'],
    });
    expect(JSON.parse(readFileSync(join(root, RATCHETS_FILE), 'utf8'))).toEqual({
      'swift-warnings': { count: 5, accepts: 'old', why: 'pending' },
    });
  });

  it.each([[[]], [['ratchet']], [['ratchet', 'swift-warnings', 'many']], [['unknown', 'x', '1']]])(
    'prints the usage for %j',
    (args) => {
      expect(run(workspace(), args)).toEqual({ exitCode: 1, lines: [USAGE] });
    },
  );

  it('runs from the process: QUALITY_ROOT wins over the working folder, success goes to stdout', () => {
    const root = workspace();
    const { running, out, err } = capturedProcess(
      ['node', 'main.ts', 'ratchet', 'swift-warnings', '5'],
      {
        QUALITY_ROOT: root,
      },
    );
    expect(runFromProcess(running)).toBe(0);
    expect(out).toEqual(['quality: swift-warnings holds at 5.\n']);
    expect(err).toEqual([]);
  });

  it('runs from the process: a failure goes to stderr and the listing is read at the root', () => {
    const root = workspace();
    const roots: string[] = [];
    const { running, out, err } = capturedProcess(['node', 'main.ts', 'licences'], {
      QUALITY_ROOT: root,
    });
    const listing = (at: string) => {
      roots.push(at);
      return JSON.stringify({ 'GPL-3.0': [{ name: 'c', versions: ['3'] }] });
    };
    expect(runFromProcess(running, listing)).toBe(1);
    expect(roots).toEqual([root]);
    expect(err).toEqual(['quality: c@3 uses GPL-3.0, which is not allowed.\n']);
    expect(out).toEqual([]);
  });

  it('runs from the process at the working folder when QUALITY_ROOT is not set', () => {
    const root = workspace();
    const { running, out } = capturedProcess(['node', 'main.ts', 'licences'], {});
    const roots: string[] = [];
    const listing = (at: string) => {
      roots.push(at);
      return JSON.stringify({ MIT: [] });
    };
    expect(runFromProcess({ ...running, cwd: () => root }, listing)).toBe(0);
    expect(roots).toEqual([root]);
    expect(out).toEqual(['quality: Every production dependency has an allowed licence.\n']);
  });

  it('asks pnpm for the production licences as JSON at the given root', () => {
    const requests: PnpmRequest[] = [];
    const listed = productionLicencesFromPnpm('/repository', (request) => {
      requests.push(request);
      return RECORDED_PNPM_LISTING;
    });
    expect(requests).toEqual([{ args: PNPM_PRODUCTION_LICENCES_ARGS, cwd: '/repository' }]);
    expect(listed).toBe(RECORDED_PNPM_LISTING);
  });

  it('checks a listing recorded from pnpm licenses: MIT passes and every other licence is named', () => {
    const outcome = run(workspace(), ['licences'], JSON.parse(RECORDED_PNPM_LISTING));
    expect(outcome.exitCode).toBe(1);
    expect(outcome.lines).toContainEqual(
      expect.stringMatching(
        /^@anthropic-ai\/claude-agent-sdk@[\d.]+ uses Unknown, which is not allowed\.$/u,
      ),
    );
    expect(outcome.lines.filter((line) => line.includes(' uses MIT,'))).toEqual([]);
  });
});
