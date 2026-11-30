import {
  ASSISTANT_CONVERSATION_ROUTE,
  ASSISTANT_OF_WINDOW_ROUTE,
  ASSISTANT_WINDOW_FACE_ROUTE,
  type AssistantConversations,
  type ProjectConversations,
} from '@crowd-control/protocol';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import type { AssistantHost } from './assistant-host.ts';
import { type ProjectConversationChoice, registerAssistantRoutes } from './assistant-routes.ts';

const FOLDER = '/dev/shop';
const STILL_OPEN = 'Essa conversa ainda está aberta em outro terminal.';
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
  const window = { folder: FOLDER };
  const host = {
    windowFolder: () => window.folder,
    windowAssistant: (folders: readonly string[]) => {
      window.folder = folders[0] ?? FOLDER;
      return null;
    },
    placeWindowFace: (folder: string) => {
      calls.push(`place:${folder}`);
    },
    snapshot: () => ({ view: { windows: {} } }),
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
    attach: (folder, { sessionId, reopen }) => {
      calls.push(`attach:${folder}:${String(sessionId)}${reopen === true ? ':reopen' : ''}`);
      if (sessionId === 'session-elsewhere') {
        return Promise.resolve({ refused: 'open_elsewhere' as const, message: STILL_OPEN });
      }
      return Promise.resolve({
        opened: { terminalId: 'terminal-1', inVsCode: true, command: 'claude' },
      });
    },
    detach: (folder) => {
      calls.push(`detach:${folder}`);
      return true;
    },
    follow: (folder) => {
      calls.push(`follow:${folder}`);
    },
    followSession: ({ folder, sessionId }) => {
      calls.push(`follow-session:${folder}:${sessionId}`);
    },
    followBehind: (folder) => {
      calls.push(`follow-behind:${folder}`);
    },
  };
  registerAssistantRoutes(server, {
    assistant: host,
    projects: withProjects ? projects : null,
  });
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

  it('a reopen asks for it, and a conversation still open elsewhere is refused with the sentence', async () => {
    const { post, calls } = setup();
    expect((await post({ project: { sessionId: 'session-1', reopen: true } })).statusCode).toBe(
      200,
    );
    const refused = await post({ project: { sessionId: 'session-elsewhere', reopen: true } });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toEqual({ error: 'open_elsewhere', message: STILL_OPEN });
    expect(calls.filter((call) => call.startsWith('attach'))).toEqual([
      `attach:${FOLDER}:session-1:reopen`,
      `attach:${FOLDER}:session-elsewhere:reopen`,
    ]);
  });

  it('choosing an assistant conversation lets the project conversation of the folder go', async () => {
    const { post, calls } = setup();
    await post({ sessionId: 'assistant-1' });
    expect(calls).toContain('assistant:assistant-1');
    expect(calls).toContain(`detach:${FOLDER}`);
  });

  it('a window telling its folders makes the live conversation of its folder followed', async () => {
    const { server, calls } = setup();
    await server.inject({
      method: 'POST',
      url: ASSISTANT_OF_WINDOW_ROUTE,
      payload: { folders: ['/dev/blog'], windowId: null },
    });
    expect(calls).toEqual(['follow:/dev/blog']);
  });

  it("a window whose focused terminal runs a session follows that session in the session's folder", async () => {
    const { server, calls } = setup();
    await server.inject({
      method: 'POST',
      url: ASSISTANT_OF_WINDOW_ROUTE,
      payload: { folders: ['/dev/garage'], windowId: 'w1', sessionId: 'session-garage' },
    });
    expect(calls).toEqual(['follow-session:/dev/garage:session-garage']);
  });

  it('a window placed behind gets its face and follows the live conversation of its folder, without the front', async () => {
    const { server, calls } = setup();
    await server.inject({
      method: 'POST',
      url: ASSISTANT_WINDOW_FACE_ROUTE,
      payload: { folder: '/dev/blog' },
    });
    expect(calls).toEqual(['place:/dev/blog', 'follow-behind:/dev/blog']);
  });

  it('without the assistant brain, a project conversation is refused', async () => {
    const { post } = setup(false);
    const reply = await post({ project: { sessionId: null } });
    expect(reply.statusCode).toBe(409);
    expect(reply.json()).toMatchObject({ error: 'unavailable' });
  });
});
