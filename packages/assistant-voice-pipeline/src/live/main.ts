import { fileURLToPath } from 'node:url';
import { LIVE_USAGE, LiveOptionsError, parseLiveOptions } from './options.ts';
import { runLiveSession } from './session.ts';

const repository = fileURLToPath(new URL('../../../../', import.meta.url));

try {
  if (process.argv.includes('--help')) {
    process.stdout.write(`${LIVE_USAGE}\n`);
    process.exit(0);
  }
  const options = parseLiveOptions(process.argv.slice(2));
  const result = await runLiveSession(options, repository, (line) => {
    process.stdout.write(`${line}\n`);
  });
  process.exitCode = result.exitCode;
} catch (error) {
  if (error instanceof LiveOptionsError) {
    process.stderr.write(`${error.message}\n${LIVE_USAGE}\n`);
    process.exitCode = 64;
  } else {
    throw error;
  }
}
