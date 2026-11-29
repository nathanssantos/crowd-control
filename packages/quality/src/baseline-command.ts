import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  type Baseline,
  baselineSchema,
  baselineVerdict,
  FINDING_FORMATS,
  type FindingFormat,
  findingsFrom,
  keyOf,
  shrunkBaseline,
} from './baseline.ts';

export const BASELINE_FOLDER = 'packages/quality/policy/baselines';
export const BASELINE_USAGE =
  'Usage: quality baseline-check|baseline-shrink|baseline-accept <name> <ruff|swiftlint|mypy|knip|jscpd> <folder the tool ran in> <report file>';
const INDENT = 2;
const EMPTY_BASELINE: Baseline = { reasons: {}, findings: [] };

export interface BaselineRequest {
  root: string;
  args: readonly string[];
}

export interface BaselineOutcome {
  exitCode: 0 | 1;
  lines: string[];
}

function isFormat(text: string | undefined): text is FindingFormat {
  return FINDING_FORMATS.some((format) => format === text);
}

function baselineFile(root: string, name: string): string {
  return join(root, BASELINE_FOLDER, `${name}.json`);
}

function readBaseline(root: string, name: string): Baseline {
  const file = baselineFile(root, name);
  if (!existsSync(file)) return EMPTY_BASELINE;
  return baselineSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
}

function writeBaseline(file: string, baseline: Baseline): void {
  writeFileSync(file, `${JSON.stringify(baseline, null, INDENT)}\n`);
}

export function runBaselineCommand({ root, args }: BaselineRequest): BaselineOutcome {
  const [command, name, format, base, report] = args;
  if (name === undefined || !isFormat(format) || base === undefined || report === undefined) {
    return { exitCode: 1, lines: [BASELINE_USAGE] };
  }
  const findings = findingsFrom(format, {
    text: readFileSync(resolve(root, report), 'utf8'),
    root,
    base: resolve(root, base),
  });
  const baseline = readBaseline(root, name);
  if (command === 'baseline-check') {
    const verdict = baselineVerdict(baseline, findings);
    if (verdict.length > 0)
      return { exitCode: 1, lines: verdict.map((line) => `${name}: ${line}`) };
    return {
      exitCode: 0,
      lines: [`${name}: ${String(findings.length)} findings, all accepted in the baseline.`],
    };
  }
  if (command === 'baseline-shrink') {
    try {
      writeBaseline(baselineFile(root, name), shrunkBaseline(baseline, findings));
    } catch (error) {
      return { exitCode: 1, lines: [error instanceof Error ? error.message : String(error)] };
    }
    return { exitCode: 0, lines: [`${name}: baseline holds ${String(findings.length)} findings.`] };
  }
  if (command === 'baseline-accept') {
    writeBaseline(baselineFile(root, name), {
      reasons: baseline.reasons,
      findings: findings.map(keyOf).sort(),
    });
    return {
      exitCode: 0,
      lines: [
        `${name}: accepted ${String(findings.length)} findings; write a reason for each rule in ${BASELINE_FOLDER}/${name}.json.`,
      ],
    };
  }
  return { exitCode: 1, lines: [BASELINE_USAGE] };
}
