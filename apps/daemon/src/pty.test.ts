import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type PtyProcess, spawnNodePty } from './pty.ts';

function started(command: string): { process: PtyProcess; directory: string } {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'crowd-control-pty-')));
  return {
    directory,
    process: spawnNodePty({
      file: '/bin/sh',
      arguments: ['-c', command],
      directory,
      environment: { PATH: '/usr/bin:/bin' },
      columns: 97,
      rows: 31,
    }),
  };
}

function finished(process: PtyProcess): Promise<{ output: string; exitCode: number }> {
  return new Promise((resolve) => {
    let output = '';
    process.onOutput((data) => {
      output += data;
    });
    process.onExit((exitCode) => {
      resolve({ output, exitCode });
    });
  });
}

describe('the real terminal', () => {
  it('runs the command in its folder, at its size, and gives the exit code', async () => {
    const { process, directory } = started('pwd; stty size; exit 3');
    const { output, exitCode } = await finished(process);
    expect(output).toContain(directory);
    expect(output).toContain('31 97');
    expect(exitCode).toBe(3);
  });

  it('what is typed reaches the command', async () => {
    const { process } = started('printf "code: "; read code; echo "got $code"');
    const end = finished(process);
    process.onOutput((data) => {
      if (data.includes('code: ')) process.write('abc\r');
    });
    expect((await end).output).toContain('got abc');
  });

  it('killing it ends the command that was waiting for an answer', async () => {
    const { process } = started('echo ready; read answer; echo never');
    const end = finished(process);
    process.onOutput((data) => {
      if (data.includes('ready')) process.kill();
    });
    expect((await end).output).not.toContain('never');
  });
});
