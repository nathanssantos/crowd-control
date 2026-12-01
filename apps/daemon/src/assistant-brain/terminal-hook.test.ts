import { PROJECT_CONVERSATION_HOOK_PATH, TOKEN_SCHEME } from '@crowd-control/protocol';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import {
  registerProjectConversationHook,
  registerTerminalHook,
  TERMINAL_HOOK_PATH,
} from './terminal-hook.ts';

const SECRET = 'hook-secret';

function setup(options: { active?: boolean; context?: () => Promise<string | null> } = {}) {
  const server = Fastify();
  const prompts: { prompt: string; transcriptPath: string | null }[] = [];
  const stops: (string | null)[] = [];
  const stopDetails: object[] = [];
  const ended = { count: 0 };
  registerTerminalHook(server, {
    holdsSecret: (candidate) => candidate === SECRET,
    brain: {
      prompted: (prompt) => {
        prompts.push(prompt);
        return options.context?.() ?? Promise.resolve('Memória: nada.');
      },
      stopped: (stop) => {
        stops.push(stop.transcriptPath);
        stopDetails.push(stop);
      },
    },
    active: () => options.active ?? true,
    ended: () => {
      ended.count += 1;
    },
    contextWaitMs: 50,
  });
  const hook = (body: object, headers: Record<string, string> = {}) =>
    server.inject({
      method: 'POST',
      url: TERMINAL_HOOK_PATH,
      headers: { authorization: `${TOKEN_SCHEME} ${SECRET}`, ...headers },
      payload: body,
    });
  return { hook, prompts, stops, stopDetails, ended };
}

describe('the hooks of the assistant terminal', () => {
  it('a hook from inside a subagent never reaches the brain; the stop brings its last message, the background work and the effort level', async () => {
    const { hook, prompts, stopDetails } = setup();
    for (const event of ['UserPromptSubmit', 'Stop']) {
      const reply = await hook({
        hook_event_name: event,
        prompt: 'x',
        agent_id: 'agent-1',
        session_id: 's',
      });
      expect(reply.statusCode).toBe(204);
    }
    expect(prompts).toEqual([]);
    expect(stopDetails).toEqual([]);
    const reply = await hook({
      hook_event_name: 'Stop',
      session_id: 's',
      transcript_path: '/t/s.jsonl',
      last_assistant_message: 'O deploy está verde.',
      background_tasks: [{ id: 'b1' }],
      effort: { level: 'high' },
    });
    expect(reply.statusCode).toBe(204);
    expect(stopDetails).toEqual([
      {
        transcriptPath: '/t/s.jsonl',
        lastMessage: 'O deploy está verde.',
        backgroundWork: true,
        permissionMode: null,
        effort: 'high',
        scheduledPrompts: null,
      },
    ]);
  });

  it('the stop brings the prompts of the session scheduled tasks, so the brain knows a turn it did not start', async () => {
    const { hook, stopDetails } = setup();
    await hook({
      hook_event_name: 'Stop',
      session_id: 's',
      session_crons: [
        {
          id: 'c1',
          schedule: '*/3 * * * *',
          recurring: true,
          prompt: '/workflow-loop resume skills',
        },
        { id: 'c2', schedule: '0 9 * * *', recurring: false },
      ],
    });
    expect(stopDetails.at(-1)).toMatchObject({
      scheduledPrompts: ['/workflow-loop resume skills'],
    });
  });

  it('a turn that ends in an API failure reaches the brain as a stop, so it never stays open', async () => {
    const { hook, stops } = setup();
    const reply = await hook({
      hook_event_name: 'StopFailure',
      session_id: 's',
      transcript_path: '/t/s.jsonl',
    });
    expect(reply.statusCode).toBe(204);
    expect(stops).toEqual(['/t/s.jsonl']);
  });

  it('a submitted prompt reaches the brain, and the context comes back as additional context', async () => {
    const { hook, prompts } = setup();
    const reply = await hook({
      hook_event_name: 'UserPromptSubmit',
      prompt: 'e o deploy?',
      transcript_path: '/t/s.jsonl',
      session_id: 's',
    });
    expect(reply.json()).toEqual({
      hookSpecificOutput: {
        hookEventName: 'UserPromptSubmit',
        additionalContext: 'Memória: nada.',
      },
    });
    expect(prompts).toEqual([
      {
        prompt: 'e o deploy?',
        transcriptPath: '/t/s.jsonl',
        source: null,
        permissionMode: null,
        effort: null,
      },
    ]);
    await hook({
      hook_event_name: 'UserPromptSubmit',
      prompt: 'oi',
      permission_mode: 'plan',
      effort: 'high',
    });
    expect(prompts.at(-1)).toMatchObject({ permissionMode: 'plan', effort: 'high' });
  });

  it('with nothing to add, or with a context that takes too long, the prompt goes as it is', async () => {
    expect(
      (
        await setup({ context: () => Promise.resolve(null) }).hook({
          hook_event_name: 'UserPromptSubmit',
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await setup({ context: () => new Promise(() => undefined) }).hook({
          hook_event_name: 'UserPromptSubmit',
          prompt: 'oi',
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await setup({ context: () => Promise.reject(new Error('no card')) }).hook({
          hook_event_name: 'UserPromptSubmit',
          prompt: 'oi',
        })
      ).statusCode,
    ).toBe(204);
  });

  it('the stop ends the turn, and the end of the session takes the conversation back', async () => {
    const { hook, stops, ended } = setup();
    expect(
      (await hook({ hook_event_name: 'Stop', transcript_path: '/t/s.jsonl' })).statusCode,
    ).toBe(204);
    expect((await hook({ hook_event_name: 'SessionEnd' })).statusCode).toBe(204);
    expect((await hook({ hook_event_name: 'Notification' })).statusCode).toBe(204);
    expect(stops).toEqual(['/t/s.jsonl']);
    expect(ended.count).toBe(1);
  });

  it('only the hooks with the secret, outside a browser and with the conversation open count', async () => {
    const { hook, prompts } = setup();
    expect(
      (await hook({ hook_event_name: 'Stop' }, { authorization: 'Bearer wrong' })).statusCode,
    ).toBe(401);
    expect((await hook({ hook_event_name: 'Stop' }, { origin: 'http://evil' })).statusCode).toBe(
      403,
    );
    expect((await hook({ prompt: 'no event name' })).statusCode).toBe(400);
    const closed = setup({ active: false });
    expect(
      (await closed.hook({ hook_event_name: 'UserPromptSubmit', prompt: 'oi' })).statusCode,
    ).toBe(204);
    expect(closed.prompts).toEqual([]);
    expect(prompts).toEqual([]);
  });
});

describe('the guidance a session the service manages gets at its start', () => {
  const GUIDANCE = 'Your replies in this session are read aloud by Vega.';

  function managed() {
    const server = Fastify();
    registerProjectConversationHook(server, {
      holdsSecret: (candidate) => candidate === SECRET,
      targetOf: (token) =>
        token === 'token-1'
          ? {
              brain: {
                prompted: () => Promise.resolve('Memória: nada.'),
                stopped: () => undefined,
              },
              ended: () => undefined,
            }
          : null,
      sessionGuidance: () => GUIDANCE,
      contextWaitMs: 50,
    });
    return (token: string, body: object) =>
      server.inject({
        method: 'POST',
        url: `${PROJECT_CONVERSATION_HOOK_PATH}/${token}`,
        headers: { authorization: `${TOKEN_SCHEME} ${SECRET}` },
        payload: { session_id: 'session-1', ...body },
      });
  }

  it('comes back from the start of a managed session, on every start source, as additional context', async () => {
    const hook = managed();
    for (const source of ['startup', 'resume', 'compact']) {
      const reply = await hook('token-1', { hook_event_name: 'SessionStart', source });
      expect(reply.json()).toEqual({
        hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: GUIDANCE },
      });
    }
  });

  it('never goes with a prompt, and a session that is not managed or a subagent gets nothing', async () => {
    const hook = managed();
    const prompted = await hook('token-1', { hook_event_name: 'UserPromptSubmit', prompt: 'oi' });
    expect(prompted.json()).toEqual({
      hookSpecificOutput: {
        hookEventName: 'UserPromptSubmit',
        additionalContext: 'Memória: nada.',
      },
    });
    const elsewhere = await hook('token-2', { hook_event_name: 'SessionStart', source: 'startup' });
    expect(elsewhere.statusCode).toBe(204);
    expect(elsewhere.body).toBe('');
    const subagent = await hook('token-1', {
      hook_event_name: 'SessionStart',
      source: 'startup',
      agent_id: 'agent-1',
    });
    expect(subagent.statusCode).toBe(204);
  });
});

describe('the hooks of a project conversation the service opened', () => {
  it('reach the conversation of their token, name its session, and end it; another token reaches nothing', async () => {
    const server = Fastify();
    const prompts: string[] = [];
    const sessions: string[] = [];
    const waits: boolean[] = [];
    const ended = { count: 0 };
    registerProjectConversationHook(server, {
      holdsSecret: (candidate) => candidate === SECRET,
      targetOf: (token) =>
        token === 'token-1'
          ? {
              brain: {
                prompted: ({ prompt }) => {
                  prompts.push(prompt);
                  return Promise.resolve(null);
                },
                stopped: () => undefined,
              },
              ended: () => {
                ended.count += 1;
              },
              sessionSeen: (sessionId) => sessions.push(sessionId),
              waiting: (waiting) => waits.push(waiting),
            }
          : null,
    });
    const hook = (token: string, body: object) =>
      server.inject({
        method: 'POST',
        url: `${PROJECT_CONVERSATION_HOOK_PATH}/${token}`,
        headers: { authorization: `${TOKEN_SCHEME} ${SECRET}` },
        payload: body,
      });
    const reply = await hook('token-1', {
      hook_event_name: 'UserPromptSubmit',
      prompt: 'roda os testes',
      session_id: 'session-1',
    });
    expect(reply.statusCode).toBe(204);
    expect(prompts).toEqual(['roda os testes']);
    expect(sessions).toEqual(['session-1']);
    await hook('token-2', { hook_event_name: 'UserPromptSubmit', prompt: 'x', session_id: 's' });
    expect(prompts).toEqual(['roda os testes']);
    for (const hook_event_name of [
      'PermissionRequest',
      'PostToolBatch',
      'PermissionRequest',
      'Stop',
    ]) {
      await hook('token-1', { hook_event_name, session_id: 'session-1', tool_name: 'Bash' });
    }
    expect(waits).toEqual([false, true, false, true, false]);
    await hook('token-1', { hook_event_name: 'SessionEnd', session_id: 'session-1' });
    expect(ended.count).toBe(1);
  });
});
