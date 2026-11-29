import {
  ASSISTANT_CONVERSATION_ROUTE,
  type AssistantConversations,
  type ProjectConversations,
} from '@crowd-control/protocol';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import type { AssistantHost } from './assistant-host.ts';
import { type ProjectConversationChoice, registerAssistantRoutes } from './assistant-routes.ts';

const FOLDER = '/dev/shop';
const OWN: AssistantConversations = {
  folder: FOLDER,
  chosen: null,
  current: 'assistant-1',
  conversations: [{ sessionId: 'assistant-1', startedAt: '2026-11-29T10:00:00.000Z' }],
};
const LISTED: ProjectConversations = {
  folder: FOLDER,
  attached: null,
  sessions: [
    { sessionId: 'session-1', title: 'Corrige o frete', lastActivityAt: '', place: 'vscode' },
  ],
};

function setup(withProjects = true) {
  const server = Fastify();
  const calls: string[] = [];
  const host = {
    windowFolder: () => FOLDER,
    conversations: () => ({ ...OWN, folder: '/dev' }),
    chooseConversation: (sessionId: string | null) => {
      calls.push(`assistant:${String(sessionId)}`);
      return 'chosen' as const;
    },
  } as unknown as AssistantHost;
  const projects: ProjectConversationChoice = {
    list: (folder) => {
      calls.push(`list:${folder}`);
      return LISTED;
    },
    attach: (folder, sessionId) => {
      calls.push(`attach:${folder}:${String(sessionId)}`);
      return Promise.resolve({
        opened: { terminalId: 'terminal-1', inVsCode: true, command: 'claude' },
      });
    },
    detach: (folder) => {
      calls.push(`detach:${folder}`);
      return true;
    },
  };
  registerAssistantRoutes(server, host, withProjects ? projects : undefined);
  const post = (payload: object) =>
    server.inject({ method: 'POST', url: ASSISTANT_CONVERSATION_ROUTE, payload });
  return { server, calls, post };
}

describe('choosing the conversation of a folder', () => {
  it('lists the folder sessions and a new conversation next to the assistant ones', async () => {
    const { server } = setup();
    const reply = await server.inject({ method: 'GET', url: ASSISTANT_CONVERSATION_ROUTE });
    expect(reply.json()).toEqual({ ...OWN, folder: '/dev', project: LISTED });
  });

  it('a project conversation, new or from the list, is attached in the folder of the window', async () => {
    const { post, calls } = setup();
    const reply = await post({ project: { sessionId: null } });
    expect(reply.json()).toMatchObject({
      opened: { terminalId: 'terminal-1', inVsCode: true },
      project: LISTED,
    });
    await post({ project: { sessionId: 'session-1' } });
    expect(calls.filter((call) => call.startsWith('attach'))).toEqual([
      `attach:${FOLDER}:null`,
      `attach:${FOLDER}:session-1`,
    ]);
  });

  it('choosing an assistant conversation lets the project conversation of the folder go', async () => {
    const { post, calls } = setup();
    await post({ sessionId: 'assistant-1' });
    expect(calls).toContain('assistant:assistant-1');
    expect(calls).toContain(`detach:${FOLDER}`);
  });

  it('without the assistant brain, a project conversation is refused', async () => {
    const { post } = setup(false);
    const reply = await post({ project: { sessionId: null } });
    expect(reply.statusCode).toBe(409);
    expect(reply.json()).toMatchObject({ error: 'unavailable' });
  });
});
