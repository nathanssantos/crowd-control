import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyWorkspace, type WorkspaceState } from '@crowd-control/core';
import {
  type AssistantCommand,
  type AssistantSettingKey,
  type AssistantSettingsPatch,
  type AssistantToolName,
  DEFAULT_ASSISTANT_SETTINGS,
  type IdentityPatch,
  type TerminalSession,
} from '@crowd-control/protocol';
import type { PersonaChange } from '../assistant/persona-file.ts';
import { describe, expect, it } from 'vitest';
import { ensureAssistantHome } from '../assistant-home.ts';
import type { CommandResult } from './command-channel.ts';
import type { AssistantDesktop } from './desktop.ts';
import { createMemory } from './memory.ts';
import { createProjectFiles } from './project-files.ts';
import { createSecretMask } from './secret-mask.ts';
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

async function setup(
  result: CommandResult = { outcome: 'done', message: null },
  voiceRefusal?: (voiceId: string) => string | null,
  declared: readonly AssistantSettingKey[] = [],
) {
  const root = mkdtempSync(join(tmpdir(), 'crowd-control-tools-'));
  const home = await ensureAssistantHome(join(root, 'assistant'));
  mkdirSync(join(root, 'shop'));
  writeFileSync(join(root, 'shop', 'README.md'), '# Loja\n');
  writeFileSync(join(root, 'shop', '.env'), 'API_KEY=sk-live-9f8a7b6c5d4e\n');
  const mask = createSecretMask();
  const desktopCalls: unknown[][] = [];
  const browser: { current: string | null } = { current: null };
  const desktop: { current: AssistantDesktop | null } = {
    current: {
      openAddress: (url) => {
        desktopCalls.push(['openAddress', url]);
        return Promise.resolve();
      },
      openApp: (name) => {
        desktopCalls.push(['openApp', name]);
        return Promise.resolve();
      },
      focus: (target) => {
        desktopCalls.push(['focus', target]);
        return Promise.resolve();
      },
      listWindows: () => Promise.resolve([{ id: 'w1', app: 'Safari', title: 'YouTube' }]),
      notify: (title, body) => {
        desktopCalls.push(['notify', title, body]);
        return Promise.resolve();
      },
    },
  };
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
  const answered: AssistantCommand[] = [];
  const loopCalls: unknown[][] = [];
  const patches: AssistantSettingsPatch[] = [];
  const identities: IdentityPatch[] = [];
  const personaChanges: PersonaChange[] = [];
  const values: Record<string, unknown> = {
    ...DEFAULT_ASSISTANT_SETTINGS,
    voice: 'pf_dora',
    personaText: 'Você é {nome}.',
    personaTraits: { honestidade: 90, humor: 75 },
  };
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
    answerChannel: {
      run: (command) => {
        answered.push(command);
        return Promise.resolve(result);
      },
    },
    updateAssistantSettings: (patch) => {
      patches.push(patch);
      Object.assign(values, patch);
    },
    changeIdentity: (patch) => {
      identities.push(patch);
      Object.assign(values, patch);
    },
    ...(voiceRefusal === undefined ? {} : { voiceRefusal }),
    settingValue: (key) => values[key],
    identityDeclares: (key) => declared.includes(key),
    changePersona: (change) => {
      personaChanges.push(change);
      if (change.text !== undefined) values.personaText = change.text;
      if (change.traits !== undefined) {
        values.personaTraits = { ...(values.personaTraits as object), ...change.traits };
      }
    },
    voices: () => [{ id: 'am_adam', label: 'Adam', language: 'en-US', installed: true }],
    models: () => [{ id: 'opus', label: 'Opus', effortLevels: ['low', 'high'] }],
    mute: () => {
      host.muted += 1;
    },
    stopSpeaking: () => {
      host.stopped += 1;
    },
    askYou: (what) => asked.push(what),
    memory: createMemory({ home: () => home, mask: mask.mask }),
    cards: { read: (project) => Promise.resolve(`# ${project}\n`) },
    files: createProjectFiles({
      projectsFolder: () => root,
      dataDirectory: join(root, 'data'),
      secretMode: () => 'names',
      mask,
    }),
    saidAt: () => '2026-11-28T12:00:00.000Z',
    openSession: (input) => Promise.resolve({ text: `aberta em ${input.project}`, isError: false }),
    readRuleSource: (input) => `regras de ${input.source}`,
    desktop: () => desktop.current,
    realBrowser: () => browser.current,
  });
  const run = (name: AssistantToolName, input: Record<string, unknown>) =>
    executeTool(executors, { name, input });
  return {
    run,
    sent,
    answered,
    loopCalls,
    patches,
    identities,
    personaChanges,
    asked,
    host,
    desktop,
    desktopCalls,
    browser,
  };
}

describe('the memory, card, file and secret tools', () => {
  it('writes, reads, corrects, removes and undoes a memory', async () => {
    const { run } = await setup();
    expect(
      await run('memory_write', { title: 'Canal', quote: 'é o #deploys', utteranceId: 'u1' }),
    ).toEqual({
      text: 'Guardado na memória como canal.',
      isError: false,
    });
    expect((await run('read_memory', { note: null })).text).toContain('[Canal](memory/canal.md)');
    expect((await run('read_memory', { note: 'canal' })).text).toContain('> é o #deploys');
    expect((await run('read_memory', { note: 'nope' })).isError).toBe(true);
    expect(
      (await run('memory_correct', { note: 'canal', quote: 'é o #releases', utteranceId: 'u2' }))
        .text,
    ).toBe('Memória canal corrigida.');
    expect((await run('memory_remove', { note: 'canal' })).text).toBe('Memória canal apagada.');
    expect((await run('memory_undo', {})).text).toBe('Desfeito: memory: remove canal.');
  });

  it('reads a card, the env key names, a file, a folder and a search', async () => {
    const { run } = await setup();
    expect((await run('read_project_card', { project: 'shop' })).text).toBe('# shop\n');
    expect((await run('read_env_names', { project: 'shop' })).text).toBe('.env: API_KEY');
    expect((await run('read_file', { path: 'shop/README.md' })).text).toContain('1: # Loja');
    expect((await run('read_file', { path: 'shop/.env' })).isError).toBe(true);
    expect((await run('list_folder', { path: 'shop' })).text).toContain('README.md');
    expect((await run('search_files', { path: 'shop', name: 'read' })).text).toBe('shop/README.md');
  });

  it('opens a session and reads a rule source through the service', async () => {
    const { run } = await setup();
    expect((await run('open_session', { project: 'shop', request: 'roda os testes' })).text).toBe(
      'aberta em shop',
    );
    expect((await run('read_rule_source', { source: 'owner_rules' })).text).toBe(
      'regras de owner_rules',
    );
  });

  it('a change of the secret files setting goes into the settings like any other', async () => {
    const { run, patches } = await setup();
    expect(
      (await run('setting_change', { key: 'secretFiles', value: { shop: 'read' } })).isError,
    ).toBe(false);
    expect(
      (await run('setting_change', { key: 'secretFiles', value: { shop: 'all' } })).isError,
    ).toBe(true);
    expect(patches).toEqual([{ secretFiles: { shop: 'read' } }]);
  });
});

describe('the desktop tools', () => {
  it('open an address in the browser, an app, a window, list windows and notify, for real', async () => {
    const { run, desktopCalls } = await setup();
    expect(await run('browser_navigate', { url: 'https://www.youtube.com' })).toEqual({
      text: 'Abri https://www.youtube.com no navegador.',
      isError: false,
    });
    expect((await run('open_app', { app: 'Música' })).text).toBe('Abri Música.');
    expect((await run('focus_window', { windowId: 'w1' })).isError).toBe(false);
    expect(JSON.parse((await run('list_windows', {})).text)).toEqual([
      { id: 'w1', app: 'Safari', title: 'YouTube' },
    ]);
    expect((await run('notify', { title: 'Pronto', body: 'O build passou.' })).isError).toBe(false);
    expect(desktopCalls).toEqual([
      ['openAddress', 'https://www.youtube.com'],
      ['openApp', 'Música'],
      ['focus', { windowId: 'w1' }],
      ['notify', 'Pronto', 'O build passou.'],
    ]);
  });

  it('with a real browser in the session, opening an address points to it instead', async () => {
    const { run, browser, desktopCalls } = await setup();
    browser.current = 'mcp__claude-in-chrome__navigate';
    expect(await run('browser_navigate', { url: 'https://www.youtube.com' })).toEqual({
      text: 'Há um navegador de verdade nesta sessão: use mcp__claude-in-chrome__navigate para abrir https://www.youtube.com.',
      isError: true,
    });
    expect(desktopCalls).toEqual([]);
  });

  it('with no desktop, they answer that they are not available, and nothing pretends to open', async () => {
    const { run, desktop } = await setup();
    desktop.current = null;
    expect(await run('browser_navigate', { url: 'https://www.youtube.com' })).toEqual({
      text: NOT_AVAILABLE_YET,
      isError: true,
    });
  });

  it('a desktop that fails says why', async () => {
    const { run, desktop } = await setup();
    desktop.current = {
      ...desktop.current!,
      openApp: () => Promise.reject(new Error('Não achei o app.')),
    };
    expect(await run('open_app', { app: 'Nada' })).toEqual({
      text: 'Não achei o app.',
      isError: true,
    });
  });
});

describe('the tools the service runs', () => {
  it('reads the situation, a session, the pendings and a loop', async () => {
    const { run, loopCalls } = await setup();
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
    expect(loopCalls).toEqual([['read', { projectPath: '/repos/shop', scope: 'epic-9' }]]);
  });

  it('a request reaches a session only when it waits for one', async () => {
    const { run, sent } = await setup();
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

  it.each([
    ['agent_request', { sessionId: 'idle', text: '!rm -rf .' }],
    ['agent_request', { sessionId: 'idle', text: '  \n !git push' }],
    ['agent_answer', { sessionId: 'asking', answer: '!ls' }],
  ] as const)('%s refuses a text that opens the shell mode', async (name, input) => {
    const { run, sent, answered } = await setup();
    const answer = await run(name, input);
    expect(answer.isError).toBe(true);
    expect(answer.text).toContain('modo shell');
    expect([...sent, ...answered]).toEqual([]);
  });

  it('a "!" that is not the first character is typed', async () => {
    const { run, sent } = await setup();
    await run('agent_request', { sessionId: 'idle', text: 'roda isso!' });
    expect(sent).toHaveLength(1);
  });

  it('an answer reaches a session only when it asked a question, by the channel that may type into it', async () => {
    const { run, sent, answered } = await setup();
    await run('agent_answer', { sessionId: 'asking', answer: 'A' });
    expect((await run('agent_answer', { sessionId: 'permission', answer: 'sim' })).isError).toBe(
      true,
    );
    expect((await run('agent_answer', { sessionId: 'idle', answer: 'A' })).isError).toBe(true);
    expect((await run('agent_answer', { sessionId: 'nope', answer: 'A' })).isError).toBe(true);
    expect(answered).toEqual([{ kind: 'type_into_session', sessionId: 'asking', text: 'A' }]);
    expect(sent).toEqual([]);
  });

  it('a command no window ran comes back as a failure', async () => {
    const { run } = await setup({ outcome: 'expired', message: 'Nenhuma janela.' });
    expect(await run('agent_request', { sessionId: 'idle', text: 'x' })).toEqual({
      text: 'Nenhuma janela.',
      isError: true,
    });
    expect(await run('focus_terminal', { sessionId: 'idle' })).toEqual({
      text: 'Nenhuma janela.',
      isError: true,
    });
    const silent = await setup({ outcome: 'failed', message: null });
    expect((await silent.run('agent_request', { sessionId: 'idle', text: 'x' })).isError).toBe(
      true,
    );
    expect((await silent.run('focus_terminal', { sessionId: 'idle' })).isError).toBe(true);
  });

  it('brings a terminal to the front through the command channel', async () => {
    const { run, sent } = await setup();
    expect((await run('focus_terminal', { sessionId: 'idle' })).isError).toBe(false);
    expect(sent).toEqual([{ kind: 'focus_terminal', sessionId: 'idle' }]);
  });

  it('pauses, resumes and changes the mode of a loop', async () => {
    const { run, loopCalls } = await setup();
    await run('loop_pause', { projectId: 'shop', scope: 'epic-9' });
    await run('loop_resume', { projectId: 'shop', scope: 'epic-9' });
    await run('loop_set_mode', { projectId: 'shop', scope: 'epic-9', mode: 'economico' });
    expect(loopCalls.map((call) => call[0])).toEqual(['pause', 'resume', 'mode']);
  });

  it('changes any of its own stored settings, by the one name every part uses', async () => {
    const { run, patches } = await setup();
    await run('setting_change', { key: 'personaPath', value: '/home/persona.md' });
    await run('setting_change', { key: 'teamsSending', value: true });
    await run('setting_change', { key: 'speechVolume', value: 0.4 });
    expect((await run('setting_change', { key: 'name', value: '' })).isError).toBe(true);
    expect((await run('setting_change', { key: 'persona', value: 'x' })).isError).toBe(true);
    expect(patches).toEqual([
      { personaPath: '/home/persona.md' },
      { teamsSending: true },
      { speechVolume: 0.4 },
    ]);
  });

  it('a setting the identity file declares changes there; one it does not, in the settings', async () => {
    const { run, patches, identities } = await setup(
      { outcome: 'done', message: null },
      undefined,
      ['model', 'name', 'voice'],
    );
    expect((await run('setting_change', { key: 'model', value: 'sonnet' })).isError).toBe(false);
    await run('setting_change', { key: 'name', value: 'Case' });
    await run('setting_change', { key: 'voice', value: 'pm_alex' });
    await run('setting_change', { key: 'wakePhrases', value: ['ei {nome}'] });
    await run('setting_change', { key: 'color', value: '#123456' });
    expect((await run('setting_change', { key: 'voice', value: '' })).isError).toBe(true);
    expect(identities).toEqual([{ model: 'sonnet' }, { name: 'Case' }, { voice: 'pm_alex' }]);
    expect(patches).toEqual([{ wakePhrases: ['ei {nome}'] }, { color: '#123456' }]);
  });

  it('the persona text and traits change in the persona file', async () => {
    const { run, personaChanges, patches } = await setup();
    expect((await run('setting_change', { key: 'personaText', value: 'Outro.' })).text).toBe(
      'Changed personaText from 14 characters starting “Você é {nome}.” to 6 characters starting “Outro.”. Your session restarts after this turn ends, and the conversation continues where it was.',
    );
    await run('setting_change', { key: 'personaTraits', value: { humor: 40 } });
    expect(
      (await run('setting_change', { key: 'personaTraits', value: { sarcasmo: 40 } })).isError,
    ).toBe(true);
    expect(personaChanges).toEqual([{ text: 'Outro.' }, { traits: { humor: 40 } }]);
    expect(patches).toEqual([]);
  });

  it('the answer gives the previous value, so the brain can put it back', async () => {
    const { run } = await setup();
    expect((await run('setting_change', { key: 'speechRate', value: 0.9 })).text).toBe(
      'Changed speechRate from 1 to 0.9. It takes effect from your next sentence.',
    );
  });

  it('a value out of range is refused with the range and changes nothing', async () => {
    const { run, patches } = await setup();
    const answer = await run('setting_change', { key: 'speechVolume', value: 1.5 });
    expect(answer).toEqual({
      text: 'speechVolume accepts a number from 0 to 1, in steps of 0.1.',
      isError: true,
    });
    expect(patches).toEqual([]);
  });

  it('an English voice says the language changed, to confirm in English', async () => {
    const { run } = await setup();
    const { text } = await run('setting_change', { key: 'voice', value: 'am_adam' });
    expect(text).toContain('The answer language is now English: say the confirmation in English.');
    expect(text).toContain('restarts after this turn ends');
  });

  it('lists the settings with their values, the voices and the models', async () => {
    const { run } = await setup();
    const { text, isError } = await run('settings_list', {});
    expect(isError).toBe(false);
    expect(text).toContain('- voice (the voice) = "pf_dora"');
    expect(text).toContain('- am_adam, Adam, en-US, installed');
    expect(text).toContain('- opus, Opus, low/high');
    expect((await run('settings_list', { key: 'speechRate' })).text.split('\n')).toHaveLength(2);
    expect((await run('settings_list', { key: 'nope' })).isError).toBe(true);
  });

  it('a voice that is not installed is refused, and an installed one changes the identity', async () => {
    const { run, identities } = await setup(
      { outcome: 'done', message: null },
      (voiceId) =>
        voiceId === 'af_heart' ? 'The voice Heart is not installed. Install it first.' : null,
      ['voice'],
    );
    expect(await run('setting_change', { key: 'voice', value: 'af_heart' })).toEqual({
      text: 'The voice Heart is not installed. Install it first.',
      isError: true,
    });
    await run('setting_change', { key: 'voice', value: 'pf_dora' });
    expect(identities).toEqual([{ voice: 'pf_dora' }]);
  });

  it('hears and speaks less, asks the person, and turns the voice off and on', async () => {
    const { run, host, patches, asked } = await setup();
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
    const { run } = await setup();
    expect(await run('slack_send', { recipients: ['#x'], text: 'oi' })).toEqual({
      text: NOT_AVAILABLE_YET,
      isError: true,
    });
  });

  it('an executor that breaks answers with the reason', async () => {
    const { run } = await setup();
    const broken = await executeTool(
      { read_situation: () => Promise.reject(new Error('sem banco')) },
      { name: 'read_situation', input: {} },
    );
    expect(broken).toEqual({ text: 'sem banco', isError: true });
    expect(run).toBeDefined();
  });
});
