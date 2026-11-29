import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Attempt, type HarnessMemory, harnessMemorySchema } from './schema.ts';

export const MEMORY_FILE = 'docs/assistente/sim.json';
const JSON_INDENT = 2;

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

export function writeMemory(root: string, memory: HarnessMemory): void {
  writeFileSync(join(root, MEMORY_FILE), `${JSON.stringify(memory, null, JSON_INDENT)}\n`);
}

function allAttempts(memory: HarnessMemory): Attempt[] {
  return memory.problems.flatMap((problem) => problem.attempts);
}

function problemNumber(id: string): number {
  return Number(id.slice(1));
}

function structureErrors(memory: HarnessMemory): string[] {
  const errors: string[] = [];
  const problemIds = new Set<string>();
  const attemptIds = new Set<string>();
  for (const problem of memory.problems) {
    if (problemIds.has(problem.id)) errors.push(`The problem id ${problem.id} is used twice.`);
    problemIds.add(problem.id);
    if (problemNumber(problem.id) >= memory.nextId) {
      errors.push(`nextId must be greater than ${problem.id}.`);
    }
    problem.attempts.forEach((attempt, index) => {
      const expected = `${problem.id}.${String(index + 1)}`;
      if (attempt.id !== expected) {
        errors.push(
          `${problem.id}: attempt ${String(index + 1)} must have the id ${expected}, not ${attempt.id}.`,
        );
      }
      if (attemptIds.has(attempt.id)) errors.push(`The attempt id ${attempt.id} is used twice.`);
      attemptIds.add(attempt.id);
      if ((attempt.fixed === null) !== (attempt.missed === null)) {
        errors.push(`${attempt.id}: fixed and missed are both null (not measured) or both lists.`);
      }
      if (attempt.fixed !== null && attempt.measured === null) {
        errors.push(`${attempt.id}: a measured attempt says how in measured.`);
      }
      if (
        attempt.passed !== undefined &&
        attempt.total !== undefined &&
        attempt.passed > attempt.total
      ) {
        errors.push(`${attempt.id}: passed is greater than total.`);
      }
    });
  }
  for (const attempt of allAttempts(memory)) {
    if (attempt.replacedBy !== undefined && !attemptIds.has(attempt.replacedBy)) {
      errors.push(`${attempt.id}: replacedBy names ${attempt.replacedBy}, which does not exist.`);
    }
  }
  for (const [merged, kept] of Object.entries(memory.aliases)) {
    if (problemIds.has(merged)) errors.push(`The alias ${merged} is still a problem id.`);
    if (!problemIds.has(kept))
      errors.push(`The alias ${merged} points to ${kept}, which does not exist.`);
  }
  return errors;
}

function untrackedMessage(path: string, recorded: string | null): string {
  const since = recorded === null ? 'is not recorded yet' : `changed since ${recorded} recorded it`;
  return `${path} ${since}. It is a watched harness file. Read ${MEMORY_FILE} in full, add an attempt under the problem it addresses (or open a new problem) that lists ${path} and what you predict, then run pnpm sim:stamp <attempt id>.`;
}

function coverageErrors(memory: HarnessMemory, root: string): string[] {
  const errors: string[] = [];
  const attempts = new Map(allAttempts(memory).map((attempt) => [attempt.id, attempt]));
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
    const attempt = attempts.get(coverage.attempt);
    if (attempt === undefined) {
      errors.push(`covered.${path} points to ${coverage.attempt}, which does not exist.`);
      continue;
    }
    if (!attempt.files.includes(path)) {
      errors.push(
        `covered.${path} points to ${coverage.attempt}, which does not list ${path} in files.`,
      );
      continue;
    }
    if (fileHash(root, path) !== coverage.sha256)
      errors.push(untrackedMessage(path, coverage.attempt));
  }
  return errors;
}

export function checkMemory(memory: HarnessMemory, root: string): string[] {
  return [...structureErrors(memory), ...coverageErrors(memory, root)];
}

export function stampAttempt(
  memory: HarnessMemory,
  root: string,
  attemptId: string,
): HarnessMemory {
  const attempt = allAttempts(memory).find((known) => known.id === attemptId);
  if (attempt === undefined) throw new Error(`There is no attempt ${attemptId} in ${MEMORY_FILE}.`);
  const watched = attempt.files.filter((path) => memory.harness.includes(path));
  if (watched.length === 0) {
    throw new Error(`${attemptId} lists no watched file: there is nothing to stamp.`);
  }
  const covered = { ...memory.covered };
  for (const path of watched) {
    covered[path] = { sha256: fileHash(root, path), attempt: attemptId };
  }
  return { ...memory, covered };
}

export function pendingAttempts(memory: HarnessMemory): Attempt[] {
  return allAttempts(memory).filter((attempt) => attempt.fixed === null || attempt.missed === null);
}
