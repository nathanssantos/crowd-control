import { relative, resolve } from 'node:path';
import { z } from 'zod';

export const baselineSchema = z.strictObject({
  reasons: z.record(z.string(), z.string().min(1)),
  findings: z.array(z.string()),
});

export type Baseline = z.infer<typeof baselineSchema>;

export interface Finding {
  rule: string;
  file: string;
  message: string;
}

export const FINDING_FORMATS = ['ruff', 'swiftlint', 'mypy', 'knip', 'jscpd'] as const;
export type FindingFormat = (typeof FINDING_FORMATS)[number];

const ruffSchema = z.array(
  z.object({ code: z.string(), filename: z.string(), message: z.string() }),
);
const swiftlintSchema = z.array(
  z.object({ rule_id: z.string(), file: z.string(), reason: z.string() }),
);
const knipSchema = z.object({
  issues: z.array(z.record(z.string(), z.unknown())),
});
const knipItemSchema = z.object({ name: z.string() });
const jscpdSchema = z.object({
  duplicates: z.array(
    z.object({
      lines: z.number(),
      firstFile: z.object({ name: z.string() }),
      secondFile: z.object({ name: z.string() }),
    }),
  ),
});
const MYPY_ERROR = /^(?<file>[^:\n]+):\d+(?::\d+)?: error: (?<rest>.+)$/u;
const MYPY_RULE = /\s\[(?<rule>[\w-]+)\]$/u;

const NUMBER = /\b\d+\b/gu;

export function keyOf(finding: Finding): string {
  return `${finding.rule}|${finding.file}|${finding.message.replace(NUMBER, '#')}`;
}

export function findingsFrom(
  format: FindingFormat,
  report: { text: string; root: string; base: string },
): Finding[] {
  const located = (file: string) => relative(report.root, resolve(report.base, file));
  if (format === 'ruff') {
    return ruffSchema.parse(JSON.parse(report.text)).map((entry) => ({
      rule: entry.code,
      file: located(entry.filename),
      message: entry.message,
    }));
  }
  if (format === 'knip') return knipFindings(report.text, located);
  if (format === 'jscpd') {
    return jscpdSchema.parse(JSON.parse(report.text)).duplicates.map((clone) => ({
      rule: 'duplicate',
      file: located(clone.firstFile.name),
      message: `${String(clone.lines)} lines also in ${located(clone.secondFile.name)}`,
    }));
  }
  if (format === 'swiftlint') {
    return swiftlintSchema.parse(JSON.parse(report.text)).map((entry) => ({
      rule: entry.rule_id,
      file: located(entry.file),
      message: entry.reason,
    }));
  }
  return report.text.split('\n').flatMap((line) => {
    const error = MYPY_ERROR.exec(line.trim())?.groups;
    const rest = error?.rest ?? '';
    const rule = MYPY_RULE.exec(rest)?.groups?.rule;
    if (error?.file === undefined || rule === undefined) return [];
    const message = rest.slice(0, rest.length - rule.length - '[]'.length).trim();
    return [{ rule, file: located(error.file), message }];
  });
}

function knipItems(value: unknown): unknown[] {
  if (Array.isArray(value)) return value.flatMap(knipItems);
  if (knipItemSchema.safeParse(value).success) return [value];
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(knipItems);
  return [];
}

function knipFindings(text: string, located: (file: string) => string): Finding[] {
  return knipSchema.parse(JSON.parse(text)).issues.flatMap((issue) => {
    const file = typeof issue.file === 'string' ? located(issue.file) : '';
    return Object.entries(issue)
      .filter(([category]) => category !== 'file')
      .flatMap(([category, value]) =>
        knipItems(value).flatMap((item) => {
          const parsed = knipItemSchema.safeParse(item);
          return parsed.success ? [{ rule: category, file, message: parsed.data.name }] : [];
        }),
      );
  });
}

function counted(keys: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return counts;
}

export function beyondTheBaseline(baseline: Baseline, findings: readonly Finding[]): Finding[] {
  const allowed = counted(baseline.findings);
  return findings.filter((finding) => {
    const key = keyOf(finding);
    const left = allowed.get(key) ?? 0;
    if (left === 0) return true;
    allowed.set(key, left - 1);
    return false;
  });
}

export function alreadyFixed(baseline: Baseline, findings: readonly Finding[]): string[] {
  const found = counted(findings.map(keyOf));
  return baseline.findings.filter((key) => {
    const left = found.get(key) ?? 0;
    if (left === 0) return true;
    found.set(key, left - 1);
    return false;
  });
}

export function baselineVerdict(baseline: Baseline, findings: readonly Finding[]): string[] {
  const lines: string[] = [];
  for (const finding of beyondTheBaseline(baseline, findings)) {
    lines.push(`new: ${finding.file} ${finding.rule} ${finding.message}`);
  }
  for (const key of alreadyFixed(baseline, findings)) {
    lines.push(`fixed, remove it from the baseline: ${key}`);
  }
  const rules = new Set(baseline.findings.map((key) => key.split('|')[0] ?? ''));
  for (const rule of rules) {
    if (!(rule in baseline.reasons)) lines.push(`accepted without a reason: ${rule}`);
  }
  for (const rule of Object.keys(baseline.reasons)) {
    if (!rules.has(rule)) lines.push(`reason for a rule with nothing accepted: ${rule}`);
  }
  return lines;
}

export function shrunkBaseline(baseline: Baseline, findings: readonly Finding[]): Baseline {
  const added = beyondTheBaseline(baseline, findings);
  if (added.length > 0) {
    throw new Error(`the baseline only shrinks; fix these first:\n${added.map(keyOf).join('\n')}`);
  }
  const findingsKept = findings.map(keyOf).sort();
  const rules = new Set(findingsKept.map((key) => key.split('|')[0] ?? ''));
  const reasons = Object.fromEntries(
    Object.entries(baseline.reasons).filter(([rule]) => rules.has(rule)),
  );
  return { reasons, findings: findingsKept };
}
