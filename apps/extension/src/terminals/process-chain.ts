import { execFileSync } from 'node:child_process';

const PROCESS_STATUS = '/bin/ps';
const DEEPEST_CHAIN = 6;
const FIRST_PROCESS = 1;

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

export function processChain(pid: number | null, parentOf: ParentOf = parentFromPs): number[] {
  const chain: number[] = [];
  let current = pid;
  while (current !== null && current > FIRST_PROCESS && chain.length < DEEPEST_CHAIN) {
    chain.push(current);
    current = parentOf(current);
  }
  return chain;
}
