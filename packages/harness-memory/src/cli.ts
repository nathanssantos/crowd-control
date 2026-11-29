import { runSim } from './sim-command.ts';

const outcome = runSim({
  args: process.argv.slice(2),
  root: process.env.SIM_ROOT ?? process.cwd(),
});
for (const line of outcome.out) process.stdout.write(line);
for (const line of outcome.err) process.stderr.write(line);
process.exitCode = outcome.exitCode;
