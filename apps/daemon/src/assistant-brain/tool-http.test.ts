import {
  createAssistantGate,
  createScriptedChecker,
  createScriptedJudge,
  createScriptedRelay,
} from '@crowd-control/assistant-gate';
import { ASSISTANT_TOOLS_PATH, assistantToolId } from '@crowd-control/protocol';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { holdsSecret } from '../security.ts';
import { registerToolHttp } from './tool-http.ts';
import { createToolRunner } from './tool-runner.ts';

const SECRET = 'a-tool-secret-that-is-long-enough-0123456789';
const AUTHORIZED = { authorization: `Bearer ${SECRET}` };

function toolServer() {
  const ran: string[] = [];
  const gate = createAssistantGate({
    judge: createScriptedJudge(() => []),
    relay: createScriptedRelay(() => 'no'),
    checker: createScriptedChecker(() => 'ask'),
    settings: { read: () => undefined },
    record: () => undefined,
    now: () => new Date('2026-11-28T12:00:00.000Z'),
    newId: () => 'item-1',
  });
  const runner = createToolRunner({
    gate,
    executors: {
      read_situation: () => {
        ran.push('read_situation');
        return Promise.resolve({ text: 'Tudo parado.', isError: false });
      },
      merge: () => {
        ran.push('merge');
        return Promise.resolve({ text: 'Mesclado.', isError: false });
      },
    },
  });
  const server = Fastify();
  registerToolHttp(server, {
    run: runner.fromATerminal,
    holdsSecret: holdsSecret(SECRET),
    availableTools: () => gate.availableTools(),
  });
  const call = (body: unknown, headers: Record<string, string> = AUTHORIZED) =>
    server.inject({ method: 'POST', url: ASSISTANT_TOOLS_PATH, headers, payload: body as object });
  return { server, call, ran, runner };
}

describe('the assistant tool server over HTTP', () => {
  it('only answers a caller that holds the secret, and never a browser', async () => {
    const { call } = toolServer();
    const ping = { jsonrpc: '2.0', id: 1, method: 'ping' };
    expect((await call(ping, {})).statusCode).toBe(401);
    expect((await call(ping, { authorization: 'Bearer wrong' })).statusCode).toBe(401);
    expect((await call(ping, { ...AUTHORIZED, origin: 'http://evil.example' })).statusCode).toBe(
      403,
    );
    expect((await call(ping)).json()).toEqual({ jsonrpc: '2.0', id: 1, result: {} });
  });

  it('introduces itself and lists the tools the gate offers, with their input schemas', async () => {
    const { call } = toolServer();
    const hello = await call({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26' },
    });
    expect(hello.json()).toMatchObject({
      result: { protocolVersion: '2025-03-26', serverInfo: { name: 'assistant' } },
    });
    const plain = await call({ jsonrpc: '2.0', id: 2, method: 'initialize' });
    expect(plain.json()).toMatchObject({ result: { protocolVersion: '2025-06-18' } });
    const listed = (await call({ jsonrpc: '2.0', id: 3, method: 'tools/list' })).json<{
      result: { tools: { name: string; inputSchema: { properties: object } }[] };
    }>();
    const names = listed.result.tools.map((tool) => tool.name);
    expect(names).toContain('merge');
    expect(names).not.toContain('teams_send');
    expect(
      listed.result.tools.find((tool) => tool.name === 'merge')?.inputSchema.properties,
    ).toHaveProperty('pullRequest');
  });

  it('a call from a terminal goes through the gate: a free tool runs, an outward one waits', async () => {
    const { call, ran } = toolServer();
    const free = await call({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'read_situation', arguments: {} },
    });
    expect(free.json()).toMatchObject({
      result: { content: [{ text: 'Tudo parado.' }], isError: false },
    });
    const held = await call({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'merge', arguments: { projectId: 'shop', pullRequest: '#12' } },
    });
    expect(held.json()).toMatchObject({ result: { isError: true } });
    expect(JSON.stringify(held.json())).toContain('item-1');
    expect(ran).toEqual(['read_situation']);
  });

  it('a call inside the gated session runs without a second screening', async () => {
    const { runner, ran } = toolServer();
    expect(
      (await runner.screenedByTheSession('merge', { projectId: 'shop', pullRequest: '#12' })).text,
    ).toBe('Mesclado.');
    expect(ran).toEqual(['merge']);
    expect(assistantToolId('merge')).toBe('mcp__assistant__merge');
  });

  it('a notification gets no answer; an unknown method or tool is an error', async () => {
    const { call, server } = toolServer();
    expect((await call({ jsonrpc: '2.0', method: 'notifications/initialized' })).statusCode).toBe(
      202,
    );
    expect((await call({ jsonrpc: '2.0', id: 1, method: 'resources/list' })).json()).toMatchObject({
      error: { code: -32601 },
    });
    expect(
      (
        await call({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'Bash' } })
      ).json(),
    ).toMatchObject({ error: { code: -32602 } });
    expect((await call({ nope: true })).json()).toMatchObject({ error: { code: -32600 } });
    expect((await server.inject({ method: 'GET', url: ASSISTANT_TOOLS_PATH })).statusCode).toBe(
      405,
    );
  });
});
