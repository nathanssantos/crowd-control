import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BASELINE_USAGE, runBaselineCommand } from './baseline-command.ts';
import { licenceListingSchema, licencePolicySchema, licenceViolations } from './licences.ts';
import { type Measurement, ratchetsSchema, ratchetVerdict, recordedLower } from './ratchet.ts';

export const LICENCE_POLICY_FILE = 'packages/quality/policy/licences.json';
export const RATCHETS_FILE = 'packages/quality/policy/ratchets.json';
const INDENT = 2;
const USAGE = [
  'Usage: quality licences | quality ratchet <name> <count> | quality record <name> <count>',
  BASELINE_USAGE,
].join('\n');

export interface CliEnvironment {
  args: readonly string[];
  root: string;
  listProductionLicences: () => string;
}

export interface CliOutcome {
  exitCode: 0 | 1;
  lines: string[];
}

function readJson(root: string, file: string): unknown {
  return JSON.parse(readFileSync(join(root, file), 'utf8'));
}

function countFrom(text: string | undefined): number | null {
  if (text === undefined || !/^\d+$/u.test(text)) return null;
  return Number(text);
}

function checkLicences(environment: CliEnvironment): CliOutcome {
  const policy = licencePolicySchema.parse(readJson(environment.root, LICENCE_POLICY_FILE));
  const listing = licenceListingSchema.parse(JSON.parse(environment.listProductionLicences()));
  const violations = licenceViolations(listing, policy);
  if (violations.length > 0) return { exitCode: 1, lines: violations };
  return { exitCode: 0, lines: ['Every production dependency has an allowed licence.'] };
}

function checkRatchet(environment: CliEnvironment, measured: Measurement): CliOutcome {
  const ratchets = ratchetsSchema.parse(readJson(environment.root, RATCHETS_FILE));
  const verdict = ratchetVerdict(ratchets, measured);
  if (verdict.length > 0) return { exitCode: 1, lines: verdict };
  return { exitCode: 0, lines: [`${measured.name} holds at ${measured.count}.`] };
}

function recordRatchet(environment: CliEnvironment, measured: Measurement): CliOutcome {
  const ratchets = ratchetsSchema.parse(readJson(environment.root, RATCHETS_FILE));
  try {
    const next = recordedLower(ratchets, measured);
    writeFileSync(join(environment.root, RATCHETS_FILE), `${JSON.stringify(next, null, INDENT)}\n`);
  } catch (error) {
    return { exitCode: 1, lines: [error instanceof Error ? error.message : String(error)] };
  }
  return { exitCode: 0, lines: [`${measured.name} recorded at ${measured.count}.`] };
}

export function runQuality(environment: CliEnvironment): CliOutcome {
  const [command, name, countText] = environment.args;
  if (command === 'licences') return checkLicences(environment);
  if (command?.startsWith('baseline-') === true) return runBaselineCommand(environment);
  const count = countFrom(countText);
  if (name === undefined || count === null) return { exitCode: 1, lines: [USAGE] };
  if (command === 'ratchet') return checkRatchet(environment, { name, count });
  if (command === 'record') return recordRatchet(environment, { name, count });
  return { exitCode: 1, lines: [USAGE] };
}

export interface PnpmRequest {
  args: readonly string[];
  cwd: string;
}

export type PnpmOutput = (request: PnpmRequest) => string;

export const PNPM_PRODUCTION_LICENCES_ARGS = ['licenses', 'list', '--prod', '--json'] as const;

function pnpmOutput(request: PnpmRequest): string {
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the gate runs the developer's own pnpm, the one that installed the workspace
  return execFileSync('pnpm', request.args, { cwd: request.cwd, encoding: 'utf8' });
}

export function productionLicencesFromPnpm(root: string, output: PnpmOutput = pnpmOutput): string {
  return output({ args: PNPM_PRODUCTION_LICENCES_ARGS, cwd: root });
}

export interface QualityProcess {
  argv: readonly string[];
  env: Record<string, string | undefined>;
  cwd: () => string;
  stdout: { write: (text: string) => unknown };
  stderr: { write: (text: string) => unknown };
}

export function runFromProcess(
  running: QualityProcess,
  listProductionLicences: (root: string) => string = productionLicencesFromPnpm,
): 0 | 1 {
  const root = running.env.QUALITY_ROOT ?? running.cwd();
  const outcome = runQuality({
    args: running.argv.slice(2),
    root,
    listProductionLicences: () => listProductionLicences(root),
  });
  const stream = outcome.exitCode === 0 ? running.stdout : running.stderr;
  for (const line of outcome.lines) stream.write(`quality: ${line}\n`);
  return outcome.exitCode;
}
