import { emptyWorkspace, type WorkspaceState } from '@crowd-control/core';
import type {
  AssistantCommand,
  AssistantSettingsPatch,
  TerminalSession,
} from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import type { CommandResult } from './command-channel.ts';
import { createToolExecutors, executeTool, NOT_AVAILABLE_YET } from './tools.ts';

function session(id: string, overrides: Partial<TerminalSession> = {}): TerminalSession {
  return {
    id,
    projectId: 'shop',
    directory: '/repos/shop',
    title: 'Trabalho',
    state: 'idle',
    waiting: null,
    agents: [],
    startedAt: '2026-11-28T11:00:00.000Z',
    lastActivityAt: '2026-11-28T11:30:00.000Z',
    ...overrides,
  };
}

function setup(result: CommandResult = { outcome: 'done', message: null }) {
  const state: WorkspaceState = emptyWorkspace();
  state.projects.shop = { id: 'shop', name: 'shop', path: '/repos/shop', createdAt: '' };
  state.terminals.idle = session('idle');
  state.terminals.asking = session('asking', {
    state: 'waiting',
    waiting: {
      kind: 'question',
      toolName: null,
      text: 'Qual?',
      options: ['A'],
      since: '2026-11-28T11:50:00.000Z',
    },
  });
  state.terminals.permission = session('permission', {
    state: 'waiting',
    waiting: {
      kind: 'permission',
      toolName: 'Bash',
      text: 'Rodar?',
      options: [],
      since: '2026-11-28T11:50:00.000Z',
    },
  });
  state.pendings.shop = [
    {
      id: 'pr-12',
      projectId: 'shop',
      source: 'code',
      kind: 'review_requested',
      reference: '#12',
      title: 'Revisar',
      url: null,
      count: null,
      detail: null,
      stale: false,
    },
  ];
  const sent: AssistantCommand[] = [];
  const loopCalls: unknown[][] = [];
  const patches: AssistantSettingsPatch[] = [];
  const asked: string[] = [];
  const host = { muted: 0, stopped: 0 };
  const executors = createToolExecutors({
    workspace: () => state,
    situation: () =>
      Promise.resolve({ state, now: new Date('2026-11-28T12:00:00.000Z'), timeZone: 'UTC' }),
    projectPath: (projectId) => `/repos/${projectId}`,
    loops: {
      read: (...args) => {
        loopCalls.push(['read', ...args]);
        return Promise.resolve({ scope: 'epic-9' } as never);
      },
      pause: (...args) => {
        loopCalls.push(['pause', ...args]);
        return Promise.resolve({} as never);
      },
      resume: (...args) => {
        loopCalls.push(['resume', ...args]);
        return Promise.resolve({} as never);
      },
      setMode: (...args) => {
        loopCalls.push(['mode', ...args]);
        return Promise.resolve({} as never);
      },
    },
    commands: {
      run: (command) => {
        sent.push(command);
        return Promise.resolve(result);
      },
    },
    updateAssistantSettings: (patch) => patches.push(patch),
    mute: () => {
      host.muted += 1;
    },
    stopSpeaking: () => {
      host.stopped += 1;
    },
    askYou: (what) => asked.push(what),
  });
  const run = (name: Parameters<typeof executeTool>[1], input: Record<string, unknown>) =>
    executeTool(executors, name, input);
  return { run, sent, loopCalls, patches, asked, host };
}

describe('the tools the service runs', () => {
  it('reads the situation, a session, the pendings and a loop', async () => {
    const { run, loopCalls } = setup();
    expect((await run('read_situation', {})).text).toContain('Projeto "shop"');
    expect(JSON.parse((await run('read_session', { sessionId: 'asking' })).text)).toMatchObject({
      state: 'waiting',
      waiting: { text: 'Qual?' },
    });
    expect(await run('read_session', { sessionId: 'nope' })).toMatchObject({ isError: true });
    expect(JSON.parse((await run('read_pendings', { projectId: 'shop' })).text)).toEqual([
      { kind: 'review_requested', title: 'Revisar', reference: '#12', count: null },
    ]);
    await run('read_loop', { projectId: 'shop', scope: 'epic-9' });
    expect(loopCalls).toEqual([['read', '/repos/shop', 'epic-9']]);
  });

  it('a request reaches a session only when it waits for one', async () => {
    const { run, sent } = setup();
    expect(await run('agent_request', { sessionId: 'idle', text: 'roda os testes' })).toEqual({
      text: 'Entregue no terminal da sessão.',
      isError: false,
    });
    expect((await run('agent_request', { sessionId: 'asking', text: 'x' })).isError).toBe(true);
    expect((await run('agent_request', { sessionId: 'nope', text: 'x' })).isError).toBe(true);
    expect(sent).toEqual([
      { kind: 'type_into_session', sessionId: 'idle', text: 'roda os testes' },
    ]);
  });

  it('an answer reaches a session only when it asked a question', async () => {
    const { run, sent } = setup();
    await run('agent_answer', { sessionId: 'asking', answer: 'A' });
    expect((await run('agent_answer', { sessionId: 'permission', answer: 'sim' })).isError).toBe(
      true,
    );
    expect((await run('agent_answer', { sessionId: 'idle', answer: 'A' })).isError).toBe(true);
    expect((await run('agent_answer', { sessionId: 'nope', answer: 'A' })).isError).toBe(true);
    expect(sent).toEqual([{ kind: 'type_into_session', sessionId: 'asking', text: 'A' }]);
  });

  it('a command no window ran comes back as a failure', async () => {
    const { run } = setup({ outcome: 'expired', message: 'Nenhuma janela.' });
    expect(await run('agent_request', { sessionId: 'idle', text: 'x' })).toEqual({
      text: 'Nenhuma janela.',
      isError: true,
    });
    expect(await run('focus_terminal', { sessionId: 'idle' })).toEqual({
      text: 'Nenhuma janela.',
      isError: true,
    });
    const silent = setup({ outcome: 'failed', message: null });
    expect((await silent.run('agent_request', { sessionId: 'idle', text: 'x' })).isError).toBe(
      true,
    );
    expect((await silent.run('focus_terminal', { sessionId: 'idle' })).isError).toBe(true);
  });

  it('brings a terminal to the front through the command channel', async () => {
    const { run, sent } = setup();
    expect((await run('focus_terminal', { sessionId: 'idle' })).isError).toBe(false);
    expect(sent).toEqual([{ kind: 'focus_terminal', sessionId: 'idle' }]);
  });

  it('pauses, resumes and changes the mode of a loop', async () => {
    const { run, loopCalls } = setup();
    await run('loop_pause', { projectId: 'shop', scope: 'epic-9' });
    await run('loop_resume', { projectId: 'shop', scope: 'epic-9' });
    await run('loop_set_mode', { projectId: 'shop', scope: 'epic-9', mode: 'economico' });
    expect(loopCalls.map((call) => call[0])).toEqual(['pause', 'resume', 'mode']);
  });

  it('changes any of its own stored settings, by the one name every part uses', async () => {
    const { run, patches } = setup();
    expect((await run('setting_change', { key: 'model', value: 'opus' })).isError).toBe(false);
    await run('setting_change', { key: 'personaPath', value: '/home/persona.md' });
    await run('setting_change', { key: 'teamsSending', value: true });
    await run('setting_change', { key: 'speechVolume', value: 0.4 });
    expect((await run('setting_change', { key: 'name', value: '' })).isError).toBe(true);
    expect((await run('setting_change', { key: 'persona', value: 'x' })).isError).toBe(true);
    expect(await run('setting_change', { key: 'personaText', value: 'Outro' })).toEqual({
      text: NOT_AVAILABLE_YET,
      isError: true,
    });
    expect(patches).toEqual([
      { model: 'opus' },
      { personaPath: '/home/persona.md' },
      { teamsSending: true },
      { speechVolume: 0.4 },
    ]);
  });

  it('hears and speaks less, asks the person, and turns the voice off and on', async () => {
    const { run, host, patches, asked } = setup();
    await run('mute', {});
    await run('stop_speaking', {});
    await run('quiet_mode', { on: true });
    await run('quiet_mode', { on: false });
    await run('ask_you', { what: 'Entrar no portal', windowId: null });
    expect(host).toEqual({ muted: 1, stopped: 1 });
    expect(patches).toEqual([{ voiceOn: false }, { voiceOn: true }]);
    expect(asked).toEqual(['Entrar no portal']);
  });

  it('a tool with no executor yet answers that it is not available', async () => {
    const { run } = setup();
    expect(await run('slack_send', { recipients: ['#x'], text: 'oi' })).toEqual({
      text: NOT_AVAILABLE_YET,
      isError: true,
    });
  });

  it('an executor that breaks answers with the reason', async () => {
    const { run } = setup();
    const broken = await executeTool(
      { read_situation: () => Promise.reject(new Error('sem banco')) },
      'read_situation',
      {},
    );
    expect(broken).toEqual({ text: 'sem banco', isError: true });
    expect(run).toBeDefined();
  });
});
