import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type HarnessMemory,
  harnessMemorySchema,
  LIMITS,
  type SimRecord,
  UNTESTED,
} from './schema.ts';

export const MEMORY_FILE = 'docs/assistant/sim.json';
const INDENT = 2;
const PATH_IN_TEXT = /\.jsonl|\.local\//u;

export type ReadResult = { memory: HarnessMemory; errors: [] } | { memory: null; errors: string[] };

export function fileHash(root: string, path: string): string {
  return createHash('sha256')
    .update(readFileSync(join(root, path)))
    .digest('hex');
}

export function readMemory(root: string): ReadResult {
  const file = join(root, MEMORY_FILE);
  if (!existsSync(file)) return { memory: null, errors: [`${MEMORY_FILE} does not exist.`] };
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { memory: null, errors: [`${MEMORY_FILE} is not valid JSON: ${reason}`] };
  }
  const parsed = harnessMemorySchema.safeParse(raw);
  if (parsed.success) return { memory: parsed.data, errors: [] };
  return {
    memory: null,
    errors: parsed.error.issues.map(
      (issue) => `${MEMORY_FILE}: ${issue.path.join('.') || '(top)'}: ${issue.message}`,
    ),
  };
}

function isPrimitive(value: unknown): boolean {
  return value === null || typeof value !== 'object';
}

function formatted(value: unknown, depth: number): string {
  const inner = ' '.repeat((depth + 1) * INDENT);
  const outer = ' '.repeat(depth * INDENT);
  if (Array.isArray(value)) {
    if (value.every(isPrimitive))
      return `[${value.map((item) => JSON.stringify(item)).join(', ')}]`;
    const items = value.map((item) => inner + formatted(item, depth + 1));
    return `[\n${items.join(',\n')}\n${outer}]`;
  }
  if (value !== null && typeof value === 'object') {
    const lines = Object.entries(value).map(
      ([key, item]) => `${inner}${JSON.stringify(key)}: ${formatted(item, depth + 1)}`,
    );
    return `{\n${lines.join(',\n')}\n${outer}}`;
  }
  return JSON.stringify(value);
}

export function writeMemory(root: string, memory: HarnessMemory): void {
  writeFileSync(join(root, MEMORY_FILE), `${formatted(memory, 0)}\n`);
}

function expandedPath(memory: HarnessMemory, file: string): string {
  const colon = file.indexOf(':');
  const root = colon < 0 ? undefined : memory.paths[file.slice(0, colon)];
  return root === undefined ? file : `${root}/${file.slice(colon + 1)}`;
}

function allRecords(memory: HarnessMemory): SimRecord[] {
  return memory.causes.flatMap((cause) => cause.records);
}

function filesOf(memory: HarnessMemory, record: SimRecord): string[] {
  return record.files.map((file) => expandedPath(memory, file));
}

interface LengthCheck {
  entry: string;
  field: string;
  value: string | null;
  limit: number;
}

function tooLong({ entry, field, value, limit }: LengthCheck): string[] {
  if (value === null || value.length <= limit) return [];
  return [
    `${entry} ${field}: ${String(value.length)} characters, ${String(value.length - limit)} over the limit of ${String(limit)}.`,
  ];
}

function lineTooLong(record: SimRecord, field: 'rationale' | 'predicted' | 'observed'): string[] {
  return tooLong({ entry: record.id, field, value: record[field], limit: LIMITS.line });
}

function recordErrors(
  memory: HarnessMemory,
  { record, ids }: { record: SimRecord; ids: ReadonlySet<string> },
) {
  const errors = [
    ...lineTooLong(record, 'rationale'),
    ...lineTooLong(record, 'predicted'),
    ...lineTooLong(record, 'observed'),
  ];
  if (!memory.models.includes(record.model)) {
    errors.push(`${record.id} model: ${record.model} is not one of models.`);
  }
  if (!memory.domains.includes(record.domain)) {
    errors.push(`${record.id} domain: ${record.domain} is not one of domains.`);
  }
  if (typeof record.kept === 'string' && !ids.has(record.kept)) {
    errors.push(`${record.id} kept: names ${record.kept}, which does not exist.`);
  }
  if (
    [record.rationale, record.predicted, record.observed ?? ''].some((line) =>
      PATH_IN_TEXT.test(line),
    )
  ) {
    errors.push(`${record.id}: cite a session by its label in sessions, never by its path.`);
  }
  return errors;
}

function structureErrors(memory: HarnessMemory): string[] {
  const errors: string[] = [];
  const causeIds = new Set<string>();
  const ids = new Set(allRecords(memory).map((record) => record.id));
  const seen = new Set<string>();
  for (const cause of memory.causes) {
    if (causeIds.has(cause.id)) errors.push(`The cause id ${cause.id} is used twice.`);
    causeIds.add(cause.id);
    if (Number(cause.id.slice(1)) >= memory.nextId)
      errors.push(`nextId must be greater than ${cause.id}.`);
    errors.push(
      ...tooLong({
        entry: cause.id,
        field: 'rootCause',
        value: cause.rootCause,
        limit: LIMITS.rootCause,
      }),
    );
    if (PATH_IN_TEXT.test(cause.rootCause)) {
      errors.push(`${cause.id}: cite a session by its label in sessions, never by its path.`);
    }
    cause.records.forEach((record, index) => {
      const expected = `${cause.id}.${String(index + 1)}`;
      if (record.id !== expected) {
        errors.push(
          `${cause.id}: record ${String(index + 1)} must have the id ${expected}, not ${record.id}.`,
        );
      }
      if (seen.has(record.id)) errors.push(`The record id ${record.id} is used twice.`);
      seen.add(record.id);
      errors.push(...recordErrors(memory, { record, ids }));
    });
  }
  for (const [merged, kept] of Object.entries(memory.aliases)) {
    if (causeIds.has(merged)) errors.push(`The alias ${merged} is still a cause id.`);
    if (!causeIds.has(kept))
      errors.push(`The alias ${merged} points to ${kept}, which does not exist.`);
  }
  return errors;
}

function untrackedMessage(path: string, recorded: string | null): string {
  const since = recorded === null ? 'is not recorded yet' : `changed since ${recorded} recorded it`;
  return `${path} ${since}. It is a watched harness file. Read ${MEMORY_FILE} in full, add a record under the root cause it addresses (or open a new one) that lists ${path} and what you predict, then run pnpm sim:stamp <record id>.`;
}

function coverageErrors(memory: HarnessMemory, root: string): string[] {
  const errors: string[] = [];
  const records = new Map(allRecords(memory).map((record) => [record.id, record]));
  const watched = new Set(memory.harness);
  for (const path of Object.keys(memory.covered)) {
    if (!watched.has(path)) errors.push(`covered names ${path}, which is not in harness.`);
  }
  for (const path of memory.harness) {
    if (!existsSync(join(root, path))) {
      errors.push(
        `The watched file ${path} does not exist. Fix the harness list in ${MEMORY_FILE}.`,
      );
      continue;
    }
    const coverage = memory.covered[path];
    if (coverage === undefined) {
      errors.push(untrackedMessage(path, null));
      continue;
    }
    const record = records.get(coverage.record);
    if (record === undefined) {
      errors.push(`covered.${path} points to ${coverage.record}, which does not exist.`);
      continue;
    }
    if (!filesOf(memory, record).includes(path)) {
      errors.push(
        `covered.${path} points to ${coverage.record}, which does not list ${path} in files.`,
      );
      continue;
    }
    if (fileHash(root, path) !== coverage.sha256)
      errors.push(untrackedMessage(path, coverage.record));
  }
  return errors;
}

export function checkMemory(memory: HarnessMemory, root: string): string[] {
  return [...structureErrors(memory), ...coverageErrors(memory, root)];
}

export function stampRecord(
  memory: HarnessMemory,
  { root, recordId }: { root: string; recordId: string },
): HarnessMemory {
  const record = allRecords(memory).find((known) => known.id === recordId);
  if (record === undefined) throw new Error(`There is no record ${recordId} in ${MEMORY_FILE}.`);
  const watched = filesOf(memory, record).filter((path) => memory.harness.includes(path));
  if (watched.length === 0)
    throw new Error(`${recordId} lists no watched file: there is nothing to stamp.`);
  const covered = { ...memory.covered };
  for (const path of watched) covered[path] = { sha256: fileHash(root, path), record: recordId };
  return { ...memory, covered };
}

export function pendingRecords(memory: HarnessMemory): SimRecord[] {
  return allRecords(memory).filter(
    (record) => record.observed === null || record.observed.includes(UNTESTED),
  );
}
