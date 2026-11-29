import {
  checkMemory,
  MEMORY_FILE,
  pendingRecords,
  readMemory,
  stampRecord,
  writeMemory,
} from './harness-memory.ts';

const USAGE = 'Usage: sim check | sim stamp <record id> | sim pending';

export interface SimRequest {
  args: readonly string[];
  root: string;
}

export interface SimOutcome {
  exitCode: 0 | 1;
  out: string[];
  err: string[];
}

function failed(lines: readonly string[]): SimOutcome {
  return { exitCode: 1, out: [], err: lines.map((line) => `sim: ${line}\n`) };
}

export function runSim({ args, root }: SimRequest): SimOutcome {
  const [command, argument] = args;
  const read = readMemory(root);
  if (read.memory === null) return failed(read.errors);
  const { memory } = read;
  if (command === 'check') {
    const errors = checkMemory(memory, root);
    if (errors.length > 0) return failed(errors);
    return { exitCode: 0, out: [`sim: ${MEMORY_FILE} covers every watched file.\n`], err: [] };
  }
  if (command === 'stamp') {
    if (argument === undefined) return failed(['Usage: pnpm sim:stamp <record id>']);
    try {
      writeMemory(root, stampRecord(memory, { root, recordId: argument }));
    } catch (error) {
      return failed([error instanceof Error ? error.message : String(error)]);
    }
    return { exitCode: 0, out: [`sim: stamped the files of ${argument}.\n`], err: [] };
  }
  if (command === 'pending') {
    return {
      exitCode: 0,
      out: pendingRecords(memory).map(
        (record) => `${record.id} (${record.observed ?? 'not measured'}): ${record.rationale}\n`,
      ),
      err: [],
    };
  }
  return failed([USAGE]);
}
