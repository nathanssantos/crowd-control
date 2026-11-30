import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';

const PROCESS_STATUS = '/bin/ps';
const DEEPEST_CHAIN = 6;
const FIRST_PROCESS = 1;
const runFile = promisify(execFile);

export type ParentOf = (pid: number) => number | null;

export const parentFromPs: ParentOf = (pid) => {
  try {
    const parent = Number(
      execFileSync(PROCESS_STATUS, ['-o', 'ppid=', '-p', String(pid)], { encoding: 'utf8' }).trim(),
    );
    return Number.isInteger(parent) && parent > 0 ? parent : null;
  } catch {
    return null;
  }
};

export function parentsOfTable(table: string): ParentOf {
  const parents = new Map<number, number>();
  for (const line of table.split('\n')) {
    const [pid, parent] = line.trim().split(/\s+/u).map(Number);
    if (pid === undefined || parent === undefined) continue;
    if (Number.isInteger(pid) && Number.isInteger(parent) && parent > 0) parents.set(pid, parent);
  }
  return (pid) => parents.get(pid) ?? null;
}

export async function parentsFromOneTable(): Promise<ParentOf> {
  try {
    const { stdout } = await runFile(PROCESS_STATUS, ['-A', '-o', 'pid=,ppid=']);
    return parentsOfTable(stdout);
  } catch {
    return () => null;
  }
}

export function processChain(pid: number | null, parentOf: ParentOf = parentFromPs): number[] {
  const chain: number[] = [];
  let current = pid;
  while (current !== null && current > FIRST_PROCESS && chain.length < DEEPEST_CHAIN) {
    chain.push(current);
    current = parentOf(current);
  }
  return chain;
}
