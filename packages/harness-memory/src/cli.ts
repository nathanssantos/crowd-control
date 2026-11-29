import {
  checkMemory,
  MEMORY_FILE,
  pendingRecords,
  readMemory,
  stampRecord,
  writeMemory,
} from './harness-memory.ts';

const root = process.env.SIM_ROOT ?? process.cwd();
const [command, argument] = process.argv.slice(2);

function fail(lines: readonly string[]): never {
  for (const line of lines) process.stderr.write(`sim: ${line}\n`);
  process.exit(1);
}

const read = readMemory(root);
if (read.memory === null) fail(read.errors);
const { memory } = read;

switch (command) {
  case 'check': {
    const errors = checkMemory(memory, root);
    if (errors.length > 0) fail(errors);
    process.stdout.write(`sim: ${MEMORY_FILE} covers every watched file.\n`);
    break;
  }
  case 'stamp': {
    if (argument === undefined) fail(['Usage: pnpm sim:stamp <record id>']);
    try {
      writeMemory(root, stampRecord(memory, root, argument));
    } catch (error) {
      fail([error instanceof Error ? error.message : String(error)]);
    }
    process.stdout.write(`sim: stamped the files of ${argument}.\n`);
    break;
  }
  case 'pending': {
    for (const record of pendingRecords(memory)) {
      process.stdout.write(`${record.id} (${record.observed ?? 'not measured'}): ${record.rationale}
`);
    }
    break;
  }
  default:
    fail(['Usage: sim check | sim stamp <record id> | sim pending']);
}
