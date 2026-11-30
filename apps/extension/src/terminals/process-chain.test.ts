import { describe, expect, it } from 'vitest';
import { parentsFromOneTable, parentsOfTable, processChain } from './process-chain.ts';

describe('the parents read from one process table', () => {
  it('walk a chain without asking the system once per process', () => {
    const parentOf = parentsOfTable(
      ['  920   600', '  600    90', '   90     1', 'junk', ''].join('\n'),
    );
    expect(processChain(920, parentOf)).toEqual([920, 600, 90]);
    expect(parentOf(12345)).toBeNull();
  });

  it('come from the real table of this machine, where this process has its parent', async () => {
    const parentOf = await parentsFromOneTable();
    expect(parentOf(process.pid)).toBe(process.ppid);
  });
});
