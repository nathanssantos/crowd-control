import { execFile, type ExecException } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { answeredObservationCommand, curlConfig, observationCommand } from './observation-hooks.ts';

interface Received {
  headers: IncomingHttpHeaders;
  body: string;
}

const servers: ReturnType<typeof createServer>[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

async function panel(
  status = 204,
  answer: { body?: string; delayMs?: number } = {},
): Promise<{ address: string; received: Received[] }> {
  const received: Received[] = [];
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => (body += chunk.toString()));
    request.on('end', () => {
      received.push({ headers: request.headers, body });
      setTimeout(() => {
        response.writeHead(status).end(answer.body ?? '');
      }, answer.delayMs ?? 0);
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { address: `http://127.0.0.1:${String(port)}/hooks/observation`, received };
}

function hookConfig(address: string): string {
  const file = join(mkdtempSync(join(tmpdir(), 'crowd-control-curl-')), 'observation.curl');
  writeFileSync(
    file,
    curlConfig({ address, secretHeader: 'x-crowd-control-hook', secret: 'the-secret-123' }),
  );
  return file;
}

function exitCodeOf(error: ExecException | null): number {
  if (error === null) return 0;
  return typeof error.code === 'number' ? error.code : 1;
}

function runHook(
  command: string,
  input: string,
  environment: Record<string, string> = {},
): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve) => {
    const child = execFile(
      '/bin/sh',
      ['-c', command],
      { env: { PATH: process.env.PATH ?? '', ...environment } },
      (error, stdout, stderr) => {
        resolve({
          code: exitCodeOf(error),
          output: stdout + stderr,
        });
      },
    );
    child.stdin?.end(input);
  });
}

describe('the command the hooks of the terminal run', () => {
  it('hands the event to the panel with the secret and the process of claude code', async () => {
    const { address, received } = await panel();
    const event = '{"hook_event_name":"Stop","session_id":"t1"}';
    const result = await runHook(observationCommand(hookConfig(address)), event);
    expect(result).toEqual({ code: 0, output: '' });
    expect(received).toHaveLength(1);
    expect(received[0]?.body).toBe(event);
    expect(received[0]?.headers['x-crowd-control-hook']).toBe('the-secret-123');
    expect(Number(received[0]?.headers['x-crowd-control-pid'])).toBeGreaterThan(1);
    expect(received[0]?.headers['content-type']).toBe('application/json');
  });

  it('names, at run time, the folder of configuration and the terminal program of claude code', async () => {
    const { address, received } = await panel();
    await runHook(observationCommand(hookConfig(address)), '{}', {
      CLAUDE_CONFIG_DIR: "/accounts/a b's",
      TERM_PROGRAM: 'vscode',
    });
    expect(received[0]?.headers['x-crowd-control-config-dir']).toBe("/accounts/a b's");
    expect(received[0]?.headers['x-crowd-control-term-program']).toBe('vscode');
  });

  it('leaves both out when claude code runs with the default folder outside a known terminal', async () => {
    const { address, received } = await panel();
    await runHook(observationCommand(hookConfig(address)), '{}');
    expect(received).toHaveLength(1);
    expect(received[0]?.headers).not.toHaveProperty('x-crowd-control-config-dir');
    expect(received[0]?.headers).not.toHaveProperty('x-crowd-control-term-program');
  });

  it('stays quiet in a session the panel itself drives', async () => {
    const { address, received } = await panel();
    const result = await runHook(observationCommand(hookConfig(address)), '{}', {
      CROWD_CONTROL_MANAGED: '1',
    });
    expect(result).toEqual({ code: 0, output: '' });
    expect(received).toEqual([]);
  });

  it('never fails nor writes in the terminal when the panel is closed or refuses', async () => {
    const closed = await runHook(
      observationCommand(hookConfig('http://127.0.0.1:9/hooks/observation')),
      '{}',
    );
    expect(closed).toEqual({ code: 0, output: '' });
    const { address } = await panel(403);
    expect(await runHook(observationCommand(hookConfig(address)), '{}')).toEqual({
      code: 0,
      output: '',
    });
  });

  it('never fails when its configuration file is gone', async () => {
    expect(await runHook(observationCommand('/no/such/observation.curl'), '{}')).toEqual({
      code: 0,
      output: '',
    });
  });

  it('a path with a quote is quoted, not run', async () => {
    const folder = mkdtempSync(join(tmpdir(), "crowd-control-it's-"));
    const { address, received } = await panel();
    const file = join(folder, 'observation.curl');
    writeFileSync(
      file,
      curlConfig({ address, secretHeader: 'x-crowd-control-hook', secret: 'the-secret-123' }),
    );
    await runHook(observationCommand(file), '{}');
    expect(received).toHaveLength(1);
  });
});

describe('the command of the hooks the service answers: the start of a session and a prompt', () => {
  const ANSWER =
    '{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"Read aloud."}}';
  const START = '{"hook_event_name":"SessionStart","session_id":"t1","source":"startup"}';

  it('prints the answer of the service and nothing else, for Claude Code to read', async () => {
    const { address, received } = await panel(200, { body: ANSWER });
    const result = await runHook(answeredObservationCommand(hookConfig(address)), START, {
      TERM_PROGRAM: 'vscode',
    });
    expect(result).toEqual({ code: 0, output: ANSWER });
    expect(received[0]?.body).toBe(START);
    expect(received[0]?.headers['x-crowd-control-term-program']).toBe('vscode');
  });

  it('prints nothing when the service has nothing to say, refuses, is closed or a session the panel drives', async () => {
    const { address } = await panel(204);
    expect(await runHook(answeredObservationCommand(hookConfig(address)), START)).toEqual({
      code: 0,
      output: '',
    });
    const refusing = await panel(403, { body: '{"error":"not_a_hook"}' });
    expect(await runHook(answeredObservationCommand(hookConfig(refusing.address)), START)).toEqual({
      code: 0,
      output: '',
    });
    const closed = hookConfig('http://127.0.0.1:9/hooks/observation');
    expect(await runHook(answeredObservationCommand(closed), START)).toEqual({
      code: 0,
      output: '',
    });
    const managed = await panel(200, { body: ANSWER });
    expect(
      await runHook(answeredObservationCommand(hookConfig(managed.address)), START, {
        CROWD_CONTROL_MANAGED: '1',
      }),
    ).toEqual({ code: 0, output: '' });
    expect(managed.received).toEqual([]);
  });

  it('a service that takes too long is dropped after two seconds, printing nothing', async () => {
    const { address } = await panel(200, { body: ANSWER, delayMs: 4000 });
    const startedAt = Date.now();
    const result = await runHook(answeredObservationCommand(hookConfig(address)), START);
    expect(result).toEqual({ code: 0, output: '' });
    expect(Date.now() - startedAt).toBeLessThan(3000);
  });
});
