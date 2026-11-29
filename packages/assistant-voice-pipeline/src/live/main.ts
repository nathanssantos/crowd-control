import { fileURLToPath } from 'node:url';
import { LIVE_USAGE, LiveOptionsError, parseLiveOptions } from './options.ts';
import { EXIT_STOPPED, runLiveSession } from './session.ts';

const repository = fileURLToPath(new URL('../../../../', import.meta.url));

try {
  if (process.argv.includes('--help')) {
    process.stdout.write(`${LIVE_USAGE}\n`);
    process.exit(0);
  }
  const options = parseLiveOptions(process.argv.slice(2));
  const stop = new AbortController();
  const askStop = () => {
    if (stop.signal.aborted) process.exit(EXIT_STOPPED);
    stop.abort();
  };
  process.on('SIGINT', askStop);
  process.on('SIGTERM', askStop);
  const result = await runLiveSession(options, {
    repository,
    print: (line) => {
      process.stdout.write(`${line}\n`);
    },
    stop: stop.signal,
  });
  process.exit(result.exitCode);
} catch (error) {
  if (error instanceof LiveOptionsError) {
    process.stderr.write(`${error.message}\n${LIVE_USAGE}\n`);
    process.exitCode = 64;
  } else {
    throw error;
  }
}
