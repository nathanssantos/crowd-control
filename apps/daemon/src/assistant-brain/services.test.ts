import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  AccountTools,
  AnswerSummaryRequest,
  AssistantBrainOptions,
  AssistantTurn,
  RunAssistantTool,
  UserServerDefinitions,
} from '@crowd-control/assistant-brain';
import {
  createScriptedChecker,
  createScriptedJudge,
  createScriptedRelay,
} from '@crowd-control/assistant-gate';
import type { BrainEvent } from '@crowd-control/assistant-runtime';
import {
  ASSISTANT_COMMANDS_ROUTE,
  ASSISTANT_ITEMS_ROUTE,
  ASSISTANT_MODELS_ROUTE,
  ASSISTANT_PROJECT_OPTIONS_ROUTE,
  ASSISTANT_STREAM,
  assistantToolId,
  type AssistantState,
  type IdentityPatch,
  type JudgeVerdict,
  OPEN_IN_CLAUDE_CODE_ROUTE,
  type ProjectConversation,
  assistantSettingsOf,
  STARTING_ASSISTANT_STATUS,
  TAKE_BACK_ROUTE,
  type TerminalPurpose,
  ASSISTANT_TOOLS_SECRET_FILE,
  TOKEN_SCHEME,
} from '@crowd-control/protocol';
import Fastify, { type FastifyInstance } from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { counter, createTestBench, type TestBench } from '../testing.ts';
import type { WorkspaceManager } from '../workspace-manager.ts';
import { registerAssistantBrainRoutes } from './routes.ts';
import { WAIT_BEFORE_CALLING_MS } from '../observation/terminal-watch.ts';
import { TERMINAL_HOOK_PATH } from './terminal-hook.ts';
import { IDLE_WITHOUT_STOP_WAIT_MS } from './terminal-brain.ts';
import { voicedSessionGuidance, voiceLanguageChange } from './terminal-prompts.ts';
import { RESTART_CHECK_MS } from './terminal-settings.ts';
import { createAssistantBrainServices, pausableChecker } from './services.ts';
import { summaryWordLimit } from './spoken-answer.ts';
import type { AssistantDesktop } from './desktop.ts';
import { createDesktop } from '@crowd-control/assistant-voice-pipeline';
import type { WakeDiagnosticsControl } from '../assistant/wake-diagnostics.ts';

const WAKE_DIAGNOSTICS_UNTIL_AT = '2026-11-28T12:05:00.000Z';
const WAKE_DIAGNOSTICS_ON: WakeDiagnosticsControl = {
  turnOn: () => Promise.resolve({ untilAt: WAKE_DIAGNOSTICS_UNTIL_AT, heard: [] }),
  turnOff: () => Promise.resolve({ untilAt: null, heard: [] }),
  view: () => ({ untilAt: WAKE_DIAGNOSTICS_UNTIL_AT, heard: [] }),
};

const SPOKEN_SUMMARY = 'Corrigi o frete e os testes passaram. Quer que eu abra o PR?';

const TURN = {
  turnId: 'turn-1',
  text: 'mescla o PR 12',
  name: 'Case',
  model: 'sonnet',
  persona: { prompt: 'Fala curta.', honesty: 90, humor: 75 },
};

function setup(
  verdict: JudgeVerdict['verdict'] = 'approve',
  assistantHome?: string,
  desktop?: AssistantDesktop,
) {
  const bench = createTestBench();
  const manager = bench.newManager();
  const projects = mkdtempSync(join(tmpdir(), 'crowd-control-projects-'));
  const dataDirectory = mkdtempSync(join(tmpdir(), 'crowd-control-data-'));
  const claudeHome = mkdtempSync(join(tmpdir(), 'crowd-control-claude-'));
  const cardsWritten: string[] = [];
  const sessions: {
    options: AssistantBrainOptions;
    sent: AssistantTurn[];
    accounts: AccountTools[];
    closed: boolean;
  }[] = [];
  const terminals: TerminalPurpose[] = [];
  const gitCalls: string[][] = [];
  const muted = { count: 0 };
  const identities: IdentityPatch[] = [];
  const projectVoice = { active: false, saved: [] as string[] };
  const frontWindow = {
    folder: null as string | null,
    conversations: [] as { folder: string; conversation: ProjectConversation | null }[],
  };
  const persona = {
    text: 'Você é {nome}.',
    view: {
      path: '/persona.md',
      honesty: 90,
      humor: 75,
      loadedAt: '',
      problem: null,
      identity: { name: 'Hub' } as { name?: string },
    },
    changes: [] as unknown[],
  };
  const clock = { at: Date.parse('2026-11-28T12:00:00.000Z') };
  const nextId = counter();
  let run: RunAssistantTool = (_name, _input) => Promise.reject(new Error('no tool server'));
  const judge = createScriptedJudge((items) =>
    items.map((item) => ({ itemId: item.id, verdict }) as JudgeVerdict),
  );
  const checkerLife = { warms: 0, rests: 0, closes: 0 };
  const checker = Object.assign(
    createScriptedChecker(() => 'ask'),
    {
      warm: () => {
        checkerLife.warms += 1;
      },
      rest: () => {
        checkerLife.rests += 1;
      },
      close: () => {
        checkerLife.closes += 1;
      },
    },
  );
  const storedServers: Record<string, UserServerDefinitions[string]> = {};
  const summariesAsked: AnswerSummaryRequest[] = [];
  const services = createAssistantBrainServices({
    config: {
      dataDirectory,
      port: 4999,
      browseRoot: projects,
      claudeConfigDirectory: claudeHome,
      ...(assistantHome === undefined ? {} : { assistantHome }),
    },
    manager,
    store: bench.store,
    loops: {
      list: () => Promise.reject(new Error('no loop skill')),
      read: () => Promise.reject(new Error('unused')),
      pause: () => Promise.reject(new Error('unused')),
      resume: () => Promise.reject(new Error('unused')),
      setMode: () => Promise.reject(new Error('unused')),
    },
    openTerminal: (purpose) => {
      terminals.push(purpose);
      return Promise.resolve({ terminalId: 'terminal-1', command: '', directory: '' });
    },
    host: () => ({
      setMuted: () => {
        muted.count += 1;
        return STARTING_ASSISTANT_STATUS;
      },
      stopSpeaking: () => undefined,
      changeIdentity: (patch) => {
        identities.push(patch);
        Object.assign(persona.view.identity, patch);
      },
      saveProjectVoice: (voice) => {
        if (projectVoice.active) projectVoice.saved.push(voice);
        return projectVoice.active;
      },
      persona: () => persona.view,
      personaText: () => persona.text,
      changePersona: (change) => persona.changes.push(change),
      wakeDiagnostics: () => WAKE_DIAGNOSTICS_ON,
      windowFolder: () => frontWindow.folder,
      setFolderConversation: (folder, conversation) =>
        frontWindow.conversations.push({ folder, conversation }),
    }),
    now: () => new Date(clock.at),
    newId: () => `id-${String(nextId())}`,
    ...(desktop === undefined ? {} : { desktop: () => desktop }),
    createBrain: (options) => {
      const session = {
        options,
        sent: [] as AssistantTurn[],
        accounts: [] as AccountTools[],
        closed: false,
      };
      sessions.push(session);
      return {
        send: (turn) => session.sent.push(turn),
        contextUsage: () => Promise.resolve({ totalTokens: 0, categories: [], mcpTools: [] }),
        cancel: () => Promise.resolve(),
        changeModel: () => Promise.resolve(),
        changeEffort: () => Promise.resolve(),
        changePersona: () => undefined,
        changeAccount: (account) => session.accounts.push(account),
        close: () => {
          session.closed = true;
        },
      };
    },
    judge,
    relay: createScriptedRelay(() => 'no'),
    checker,
    userServerDefinitions: () => storedServers,
    listMcpServers: () =>
      Promise.resolve([
        {
          name: 'claude.ai Gmail',
          status: 'connected',
          scope: 'claudeai',
          config: { type: 'claudeai-proxy', url: 'https://g', id: 'g' },
        },
        {
          name: 'figma',
          status: 'connected',
          scope: 'user',
          config: { type: 'http', url: 'https://f' },
        },
      ]),
    toolServer: (runTool) => {
      run = runTool;
      return { type: 'http', url: 'http://in-process' };
    },
    git: (directory, args) => {
      gitCalls.push([directory, ...args]);
      return Promise.resolve('');
    },
    writeCard: (sources) => {
      cardsWritten.push(sources.project);
      return Promise.resolve(
        `# ${sources.project} (versão ${String(cardsWritten.length)})\n\n## Como se escreve o que sai\nSem nomes. (CLAUDE.md)`,
      );
    },
    writeOwnerCard: () => Promise.resolve('- Escreva simples. (CLAUDE.md)'),
    summarizeAnswer: (request) => {
      summariesAsked.push(request);
      return Promise.resolve({ spoken: SPOKEN_SUMMARY, leftOut: true });
    },
  });
  const events: BrainEvent[] = [];
  services.brain.listen((event) => events.push(event));
  const status = (state: AssistantState) => {
    bench.store.append({
      type: 'assistant.status_changed',
      payload: { status: { ...STARTING_ASSISTANT_STATUS, state, reason: null } },
    });
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  bench.store.subscribe((event) => {
    if (event.type !== 'assistant.command_requested') return;
    if (event.payload.command.kind !== 'open_terminal') return;
    const { commandId } = event.payload;
    queueMicrotask(() => {
      services.commands.claim(commandId, 'window-1');
      services.commands.finish(commandId, { windowId: 'window-1', ok: true, message: null });
    });
  });
  const server = Fastify();
  registerAssistantBrainRoutes(server, services.routes);
  return {
    bench,
    dataDirectory,
    manager,
    services,
    summariesAsked,
    sessions,
    terminals,
    gitCalls,
    muted,
    judge,
    events,
    status,
    settle,
    server,
    projects,
    clock,
    claudeHome,
    cardsWritten,
    storedServers,
    checkerLife,
    identities,
    projectVoice,
    persona,
    frontWindow,
    registerShop: () => manager.registerProject(join(projects, 'shop'), 'shop').id,
    seeSession: (event: { payload: { session: Parameters<typeof manager.recordTerminal>[0] } }) => {
      manager.recordTerminal(event.payload.session);
    },
    commandsSent: () =>
      bench.store
        .readStream(ASSISTANT_STREAM, 0)
        .filter((event) => event.type === 'assistant.command_requested'),
    run: (...args: Parameters<RunAssistantTool>) => run(...args),
  };
}

const MORE_THAN_ONE_IDLE_CHECK_MS = 300;
const ANSWERED_AFTER_MS = 1000 * 3; // 3 s

function terminalHookOf({
  server,
  dataDirectory,
}: {
  server: FastifyInstance;
  dataDirectory: string;
}) {
  const transcript = join(dataDirectory, 'session.jsonl');
  writeFileSync(transcript, '');
  const secret = readFileSync(join(dataDirectory, ASSISTANT_TOOLS_SECRET_FILE), 'utf8').trim();
  const hook = (body: object) =>
    server.inject({
      method: 'POST',
      url: TERMINAL_HOOK_PATH,
      headers: { authorization: `${TOKEN_SCHEME} ${secret}` },
      payload: { transcript_path: transcript, ...body },
    });
  return { transcript, hook };
}

function restartedServices(
  store: TestBench['store'],
  { manager, browseRoot }: { manager: WorkspaceManager; browseRoot: string },
) {
  const unused = () => Promise.reject(new Error('unused'));
  return createAssistantBrainServices({
    config: {
      dataDirectory: mkdtempSync(join(tmpdir(), 'crowd-control-data-')),
      port: 4999,
      browseRoot,
      claudeConfigDirectory: '/no/claude',
    },
    manager,
    store,
    loops: { list: unused, read: unused, pause: unused, resume: unused, setMode: unused },
    openTerminal: unused,
    userServerDefinitions: () => ({}),
    host: () => ({
      setMuted: () => STARTING_ASSISTANT_STATUS,
      stopSpeaking: () => undefined,
      changeIdentity: () => undefined,
    }),
    now: () => new Date(),
    newId: () => 'x',
    toolServer: () => ({ type: 'http', url: 'http://x' }),
  });
}

describe('the assistant brain, wired in the service', () => {
  it('prepares the home next to the projects and starts the session there', async () => {
    const { services, sessions, gitCalls, projects, settle } = setup();
    await services.start();
    expect(gitCalls[0]).toEqual([join(projects, 'assistant'), 'init', '-q']);
    services.brain.send(TURN);
    await settle();
    expect(sessions[0]!.options).toMatchObject({
      dataDirectory: join(projects, 'assistant'),
      mcpServers: {
        'claude.ai Gmail': { type: 'claudeai-proxy', url: 'https://g', id: 'g' },
        assistant: { type: 'http', url: 'http://in-process' },
      },
    });
    expect(sessions[0]!.options.mcpServers).toHaveProperty('figma', {
      type: 'http',
      url: 'https://f',
    });
    expect(sessions[0]!.options.chrome).toBe(true);
  });

  it('a private home set by the live tool holds the session, and the projects folder stays untouched', async () => {
    const privateHome = join(
      mkdtempSync(join(tmpdir(), 'crowd-control-private-')),
      'assistant-home',
    );
    const { services, sessions, gitCalls, projects, settle } = setup('approve', privateHome);
    await services.start();
    services.brain.send(TURN);
    await settle();
    expect(gitCalls[0]).toEqual([privateHome, 'init', '-q']);
    expect(sessions[0]!.options.dataDirectory).toBe(privateHome);
    expect(readdirSync(projects)).toEqual([]);
  });

  it('the open_app tool reaches the helper through the desktop of the voice pipeline', async () => {
    const sent: { name: string; params: unknown }[] = [];
    const helper = {
      command: (name: string, params?: unknown) => {
        sent.push({ name, params });
        return Promise.resolve({} as never);
      },
    };
    const { services, run } = setup('approve', undefined, createDesktop(helper));
    await services.start();
    expect(await run('open_app', { app: 'Música' })).toEqual({
      text: 'Abri Música.',
      isError: false,
    });
    expect(sent).toEqual([{ name: 'app.open', params: { name: 'Música', activate: true } }]);
  });

  it('with a list of allowed connectors, only those reach the session', async () => {
    const { services, sessions, settle, manager } = setup();
    manager.updateSettings({ assistant: { allowedConnectors: [] } });
    await services.start();
    services.brain.send(TURN);
    await settle();
    expect(sessions[0]!.options.mcpServers).not.toHaveProperty('claude.ai Gmail');
  });

  it('a held call becomes an event, is read out at the end of the turn, and a spoken yes runs it once', async () => {
    const { services, sessions, bench, status, judge, settle } = setup();
    await services.start();
    services.brain.send(TURN);
    await settle();
    const { gate } = sessions[0]!.options;
    const call = {
      toolName: assistantToolId('merge'),
      input: { projectId: 'shop', pullRequest: '#12' },
    };
    expect((await gate.screen(call)).verdict).toBe('held');
    const recorded = bench.store.readStream(ASSISTANT_STREAM, 0).map((event) => event.type);
    expect(recorded).toContain('assistant.gate.proposed');
    status('speaking');
    status('waiting');
    expect(services.gate.items()[0]?.state).toBe('read_out');
    const said = {
      id: 'u-1',
      source: 'microphone' as const,
      text: 'pode',
      capturedAt: '2026-11-28T12:00:01.000Z',
      overlapsAssistantSpeech: false,
    };
    services.flow.takeUtterance(said);
    services.brain.send({ ...TURN, turnId: 'turn-2', text: 'pode' });
    await settle();
    expect(judge.calls[0]?.utterance).toEqual(said);
    expect(sessions[0]!.sent[1]!.notice).toContain('A pessoa autorizou o item');
    expect(await gate.screen(call)).toMatchObject({ verdict: 'run' });
    expect((await gate.screen(call)).verdict).toBe('held');
  });

  it('nothing outward runs without the gate, from the session or from a terminal', async () => {
    const { services, run, server } = setup();
    expect((await run('read_situation', {})).text).toContain('Situação às');
    expect((await run('mute', {})).isError).toBe(false);
    expect(services.gate.items()).toEqual([]);
    const fromATerminal = await services.routes.tools.run('merge', {
      projectId: 'shop',
      pullRequest: '#12',
    });
    expect(fromATerminal.isError).toBe(true);
    expect(services.gate.items()[0]?.state).toBe('proposed');
    expect(
      (await server.inject({ method: 'GET', url: ASSISTANT_ITEMS_ROUTE })).json(),
    ).toMatchObject({
      items: [{ toolName: 'mcp__assistant__merge' }],
    });
  });

  it('a click on a shown item approves it through the item routes', async () => {
    const { services, server, sessions, settle, clock } = setup();
    services.brain.send(TURN);
    await settle();
    await services.routes.tools.run('merge', { projectId: 'shop', pullRequest: '#12' });
    const itemId = services.gate.items()[0]!.id;
    const answer = () =>
      server.inject({
        method: 'POST',
        url: `${ASSISTANT_ITEMS_ROUTE}/${itemId}/answer`,
        payload: { decision: 'approve' },
      });
    expect((await answer()).json()).toEqual({ refusal: 'before_shown', approved: [], denied: [] });
    expect(
      (await server.inject({ method: 'POST', url: `${ASSISTANT_ITEMS_ROUTE}/${itemId}/shown` }))
        .statusCode,
    ).toBe(204);
    clock.at += 1000;
    expect((await answer()).json()).toEqual({ refusal: null, approved: [itemId], denied: [] });
    await settle();
    expect(sessions[0]!.sent[1]!.notice).toContain(`A pessoa autorizou o item ${itemId}`);
    expect(
      await services.routes.tools.run('merge', { projectId: 'shop', pullRequest: '#12' }),
    ).toMatchObject({
      isError: true,
      text: expect.stringContaining('não está disponível') as unknown,
    });
    expect(services.gate.items()[0]!.state).toBe('executed');
    expect(
      (await server.inject({ method: 'POST', url: `${ASSISTANT_ITEMS_ROUTE}/item-404/shown` }))
        .statusCode,
    ).not.toBe(204);
  });

  it('keeps the conversation id in the events, and opens it in Claude Code', async () => {
    const { services, sessions, server, terminals, bench, settle } = setup();
    services.brain.send(TURN);
    await settle();
    sessions[0]!.options.handlers.onInit({
      sessionId: 'claude-7',
      model: 'm',
      tools: [],
      mcpServers: [],
    });
    const opened = await server.inject({ method: 'POST', url: OPEN_IN_CLAUDE_CODE_ROUTE });
    expect(opened.json()).toEqual({
      terminalId: 'terminal-1',
      sessionId: 'claude-7',
      opened: { terminalId: 'terminal-1', inVsCode: true, command: '' },
    });
    expect(terminals).toEqual([{ kind: 'assistant_conversation' }]);
    expect((await server.inject({ method: 'GET', url: OPEN_IN_CLAUDE_CODE_ROUTE })).json()).toEqual(
      {
        handOver: { terminalId: 'terminal-1', sessionId: 'claude-7' },
      },
    );
    const { command } = await services.handOver.commandFor();
    expect(command).toContain("--resume 'claude-7'");
    expect(command).toContain("--name 'Case'");
    expect((await server.inject({ method: 'POST', url: TAKE_BACK_ROUTE })).json()).toEqual({
      takenBack: true,
    });
    const types = bench.store.readStream(ASSISTANT_STREAM, 0).map((event) => event.type);
    expect(types).toEqual(
      expect.arrayContaining([
        'assistant.conversation_started',
        'assistant.handed_over',
        'assistant.taken_back',
      ]),
    );
  });

  it('a session the service hands over learns once, at its start, that the assistant reads its replies aloud, in the language of its voice', async () => {
    const { services, sessions, server, settle, dataDirectory, manager } = setup();
    manager.updateSettings({ assistant: { name: 'Vega', voice: 'pm_alex' } });
    await services.start();
    services.brain.send(TURN);
    await settle();
    sessions[0]!.options.handlers.onInit({
      sessionId: 'claude-7',
      model: 'm',
      tools: [],
      mcpServers: [],
    });
    await services.handOver.open();
    const { hook } = terminalHookOf({ server, dataDirectory });
    const started = await hook({
      hook_event_name: 'SessionStart',
      source: 'startup',
      session_id: 's1',
    });
    expect(started.json()).toEqual({
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext: voicedSessionGuidance({
          name: 'Vega',
          language: 'Brazilian Portuguese',
        }),
      },
    });
    const prompt = (text: string) =>
      hook({ hook_event_name: 'UserPromptSubmit', prompt: text, session_id: 's1' });
    const first = await prompt('e o deploy?');
    expect(first.body).not.toContain('read aloud');
    expect(first.body).not.toContain('the language of the selected voice');
    manager.updateSettings({ assistant: { voice: 'pf_dora' } });
    expect((await prompt('e os testes?')).body).not.toContain('the language of the selected voice');
    manager.updateSettings({ assistant: { voice: 'bf_emma' } });
    const changed = await prompt('and the build?');
    expect(changed.json()).toMatchObject({
      hookSpecificOutput: {
        additionalContext: expect.stringContaining(
          voiceLanguageChange({ name: 'Vega', language: 'English' }),
        ) as unknown,
      },
    });
    expect((await prompt('and the lint?')).body).not.toContain(
      'the language of the selected voice',
    );
  });

  it('open in Claude Code, a spoken turn is typed there, and its answer and a typed prompt are spoken here', async () => {
    const { services, sessions, server, settle, commandsSent, events, dataDirectory, run } =
      setup();
    await services.start();
    services.brain.send(TURN);
    await settle();
    sessions[0]!.options.handlers.onInit({
      sessionId: 'claude-7',
      model: 'm',
      tools: [],
      mcpServers: [],
    });
    await services.handOver.open();
    services.brain.send({ ...TURN, turnId: 'turn-2', text: 'e o deploy?' });
    await settle();
    expect(commandsSent().at(-1)?.payload).toMatchObject({
      command: { kind: 'type_into_terminal', terminalId: 'terminal-1', text: 'e o deploy?' },
    });
    const { transcript, hook } = terminalHookOf({ server, dataDirectory });
    const context = await hook({ hook_event_name: 'UserPromptSubmit', prompt: 'e o deploy?' });
    expect(context.json()).toMatchObject({
      hookSpecificOutput: { additionalContext: expect.stringContaining('Memória') as unknown },
    });
    appendFileSync(
      transcript,
      `${JSON.stringify({ type: 'assistant', uuid: 'a1', message: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Está no ar.' }] } })}\n`,
    );
    await hook({ hook_event_name: 'Stop' });
    expect(events.slice(-2)).toEqual([
      { kind: 'piece', turnId: 'turn-2', text: 'Está no ar.' },
      { kind: 'done', turnId: 'turn-2', waitsForYou: false },
    ]);
    await hook({ hook_event_name: 'UserPromptSubmit', prompt: 'digitado no terminal' });
    expect(events.at(-1)).toMatchObject({
      kind: 'started',
      source: 'typed',
      text: 'digitado no terminal',
    });
    expect((await run('conversation_open', {})).isError).toBe(true);
    const closing = run('conversation_close', {});
    await settle();
    const exit = commandsSent().at(-1);
    const commandId = exit?.type === 'assistant.command_requested' ? exit.payload.commandId : '';
    services.commands.claim(commandId, 'window-1');
    services.commands.finish(commandId, { windowId: 'window-1', ok: true, message: null });
    expect(await closing).toMatchObject({ isError: false });
    expect(commandsSent().at(-1)?.payload).toMatchObject({
      command: { kind: 'type_into_terminal', terminalId: 'terminal-1', text: '/exit' },
    });
    services.stop();
  });

  it('open in Claude Code, a turn the person cancels with Esc before any answer ends once Claude Code went idle', async () => {
    const { services, sessions, server, settle, events, dataDirectory, claudeHome, manager } =
      setup();
    await services.start();
    services.brain.send(TURN);
    await settle();
    sessions[0]!.options.handlers.onInit({
      sessionId: 'claude-7',
      model: 'm',
      tools: [],
      mcpServers: [],
    });
    await services.handOver.open();
    services.brain.send({ ...TURN, turnId: 'turn-2', text: 'e o deploy?' });
    await settle();
    const { hook } = terminalHookOf({ server, dataDirectory });
    await hook({
      hook_event_name: 'UserPromptSubmit',
      prompt: 'e o deploy?',
      session_id: 'claude-7',
    });
    manager.recordTerminal({
      id: 'claude-7',
      projectId: null,
      directory: dataDirectory,
      title: null,
      state: 'working',
      waiting: null,
      agents: [],
      startedAt: new Date().toISOString(),
      lastActivityAt: new Date().toISOString(),
      pid: 4242,
    });
    mkdirSync(join(claudeHome, 'sessions'), { recursive: true });
    writeFileSync(
      join(claudeHome, 'sessions', '4242.json'),
      JSON.stringify({
        pid: 4242,
        sessionId: 'claude-7',
        status: 'idle',
        statusUpdatedAt: Date.now(),
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, IDLE_WITHOUT_STOP_WAIT_MS + 300));
    expect(events.at(-1)).toEqual({
      kind: 'done',
      turnId: 'turn-2',
      waitsForYou: false,
      cut: true,
    });
    services.stop();
  });

  it('open in Claude Code, model, effort and mode are one value in the terminal and in the face', async () => {
    const {
      services,
      sessions,
      server,
      settle,
      commandsSent,
      dataDirectory,
      manager,
      terminals,
      bench,
    } = setup();
    await services.start();
    services.brain.send(TURN);
    await settle();
    sessions[0]!.options.handlers.onInit({
      sessionId: 'claude-7',
      model: 'm',
      tools: [],
      mcpServers: [],
    });
    manager.updateSettings({ assistant: { effort: 'medium' } });
    await services.handOver.open();
    const { command } = await services.handOver.commandFor();
    expect(command).toContain("--model 'opus' --effort 'medium'");
    const { transcript, hook } = terminalHookOf({ server, dataDirectory });
    await hook({
      hook_event_name: 'UserPromptSubmit',
      prompt: 'digitado',
      effort: 'high',
      permission_mode: 'plan',
    });
    appendFileSync(
      transcript,
      `${JSON.stringify({ type: 'assistant', uuid: 'a1', message: { model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Oi.' }] } })}\n`,
    );
    await hook({ hook_event_name: 'Stop' });
    const assistant = () => manager.snapshot().settings.assistant;
    expect(assistant()).toMatchObject({ model: 'opus', effort: 'high' });
    const modes = bench.store
      .readStream(ASSISTANT_STREAM, 0)
      .filter((event) => event.type === 'assistant.terminal_seen');
    expect(modes.map((event) => event.payload)).toEqual([{ permissionMode: 'plan' }]);
    const before = commandsSent().length;
    manager.updateSettings({ assistant: { model: 'haiku' } });
    await settle();
    expect(
      commandsSent()
        .slice(before)
        .map((event) => event.payload),
    ).toMatchObject([
      { command: { kind: 'type_into_terminal', terminalId: 'terminal-1', text: '/exit' } },
    ]);
    bench.store.append({
      type: 'terminal.closed',
      payload: { terminalId: 'terminal-1', end: 'exited', exitCode: 0 },
    });
    await expect
      .poll(() => terminals)
      .toEqual([{ kind: 'assistant_conversation' }, { kind: 'assistant_conversation' }]);
    expect((await services.handOver.commandFor()).command).toContain(
      "--model 'haiku' --effort 'high'",
    );
    services.stop();
  });

  it('a project conversation shows its own model and effort, and never writes the assistant settings', async () => {
    const { services, manager, projects, dataDirectory, bench, settle } = setup();
    await services.start();
    const folder = join(projects, 'assistant');
    const before = manager.snapshot().settings.assistant;
    await services.projects.attach(folder, { sessionId: null });
    const brain = services.projects.current(folder)?.brain;
    const transcript = join(dataDirectory, 'project.jsonl');
    writeFileSync(transcript, '');
    await brain?.prompted({
      prompt: 'oi',
      transcriptPath: transcript,
      effort: 'xhigh',
      source: 'user',
    });
    appendFileSync(
      transcript,
      `${JSON.stringify({ type: 'assistant', uuid: 'p1', message: { model: 'claude-fable-5-2', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Oi.' }] } })}\n`,
    );
    brain?.stopped({ transcriptPath: transcript, effort: 'xhigh' });
    await settle();
    expect(manager.snapshot().settings.assistant).toEqual(before);
    const attached = bench.store
      .readStream(ASSISTANT_STREAM, 0)
      .filter((event) => event.type === 'assistant.project_conversation_attached')
      .at(-1);
    expect(attached?.payload).toMatchObject({ model: 'fable', effort: 'xhigh' });
    services.stop();
  });

  it('a project conversation speaks only its final answer, in the answer language', async () => {
    const { services, projects, dataDirectory } = setup();
    await services.start();
    const folder = join(projects, 'assistant');
    await services.projects.attach(folder, { sessionId: null });
    const brain = services.projects.current(folder)?.brain;
    const heard: string[] = [];
    brain?.listen((event) => {
      if (event.kind === 'piece') heard.push(event.text.trim());
    });
    const transcript = join(dataDirectory, 'final.jsonl');
    writeFileSync(transcript, '');
    await brain?.prompted({ prompt: 'oi', transcriptPath: transcript, source: 'user' });
    const line = (uuid: string, stopReason: string, text: string) =>
      `${JSON.stringify({ type: 'assistant', uuid, message: { stop_reason: stopReason, content: [{ type: 'text', text }] } })}\n`;
    appendFileSync(transcript, line('p1', 'tool_use', 'Vou olhar os logs.'));
    appendFileSync(transcript, line('p2', 'end_turn', 'Está tudo no ar.'));
    brain?.stopped({ transcriptPath: transcript });
    expect(heard).toEqual(['Está tudo no ar.']);
    services.stop();
  });

  it('a long final answer of a project conversation is spoken as its summary, from the summarizer the services were given', async () => {
    const { services, projects, dataDirectory, summariesAsked, settle } = setup();
    await services.start();
    const folder = join(projects, 'assistant');
    await services.projects.attach(folder, { sessionId: null });
    const brain = services.projects.current(folder)?.brain;
    const heard: string[] = [];
    brain?.listen((event) => {
      if (event.kind === 'piece') heard.push(event.text.trim());
    });
    const transcript = join(dataDirectory, 'long.jsonl');
    writeFileSync(transcript, '');
    await brain?.prompted({
      prompt: 'corrige o frete',
      transcriptPath: transcript,
      source: 'user',
    });
    const answer = [
      'Corrigi o cálculo do frete:',
      '',
      '- O desconto agora vale só acima de 200 reais.',
      '- A tabela de São Paulo foi atualizada com os valores de dezembro e os testes cobrem os dois casos.',
      '',
      'O erro vinha da regra antiga, que aplicava o desconto em qualquer pedido do estado, mesmo abaixo do valor mínimo combinado com a transportadora, e isso fazia o frete sair negativo em alguns carrinhos pequenos.',
      '',
      'Rodei os testes do módulo de pedidos e a prova do carrinho no navegador, e os dois passaram, inclusive o caso do carrinho com um item só que antes quebrava e o caso do cupom de frete grátis. A mudança está pronta para revisão desde agora há pouco.',
      '',
      'Também revisei o histórico de pedidos do último mês e nenhum outro carrinho teve o frete calculado errado, então não há valor para devolver a ninguém, e o aviso no painel pode sair hoje mesmo, depois que a revisão do PR terminar e o merge entrar.',
      '',
      'Deixei anotado no card o que ficou para depois: a tabela do Rio de Janeiro, que muda em janeiro, e o texto do aviso de frete no carrinho.',
      '',
      '```ts\nconst frete = 1;\n```',
      '',
      'Quer que eu abra o PR?',
    ].join('\n');
    brain?.stopped({ transcriptPath: transcript, lastMessage: answer });
    await settle();
    expect(summariesAsked).toEqual([
      { answer, language: 'pt-BR', maxWords: summaryWordLimit(answer, 'long') },
    ]);
    expect(heard).toEqual([SPOKEN_SUMMARY]);
    services.stop();
  });

  it('the running VS Code session of the window folder is attached with no click, on start and whenever one started after it is seen', async () => {
    const { services, manager, projects, settle } = setup();
    const folder = join(projects, 'assistant');
    const seen = (id: string, startedAt: string) => {
      manager.recordTerminal({
        id,
        projectId: null,
        directory: folder,
        title: id,
        state: 'idle',
        waiting: null,
        agents: [],
        startedAt,
        lastActivityAt: startedAt,
        termProgram: 'vscode',
      });
    };
    seen('before-start', '2026-11-28T11:00:00.000Z');
    expect(services.projects.current(folder)).toBeNull();
    await services.start();
    expect(services.projects.current(folder)?.conversation.sessionId).toBe('before-start');
    seen('started-later', '2026-11-28T12:05:00.000Z');
    await settle();
    expect(services.projects.current(folder)?.conversation.sessionId).toBe('started-later');
    manager.forgetTerminal('started-later');
    await settle();
    expect(services.projects.current(folder)?.conversation.sessionId).toBe('before-start');
    services.stop();
  });

  it('with two VS Code windows, each face follows only the conversation of its own folder', async () => {
    const { services, manager, projects, frontWindow, settle } = setup();
    const shop = join(projects, 'shop');
    const blog = join(projects, 'blog');
    for (const [id, directory] of [
      ['shop-session', shop],
      ['blog-session', blog],
    ] as const) {
      manager.recordTerminal({
        id,
        projectId: null,
        directory,
        title: id,
        state: 'idle',
        waiting: null,
        agents: [],
        startedAt: '2026-11-28T11:00:00.000Z',
        lastActivityAt: '2026-11-28T11:00:00.000Z',
        termProgram: 'vscode',
      });
    }
    await services.start();
    const faceOf = (folder: string) => {
      const heard: BrainEvent[] = [];
      services
        .brainFor({ folder: () => folder, front: () => frontWindow.folder === folder })
        .listen((event) => heard.push(event));
      return heard;
    };
    const shopFace = faceOf(shop);
    const blogFace = faceOf(blog);
    const bringToFront = (folder: string) => {
      frontWindow.folder = folder;
      services.projects.follow(folder);
    };
    bringToFront(shop);
    bringToFront(blog);
    expect(frontWindow.conversations.at(-1)).toMatchObject({
      folder: blog,
      conversation: { sessionId: 'blog-session' },
    });
    services.projects.observed({
      hook_event_name: 'UserPromptSubmit',
      session_id: 'shop-session',
      prompt: 'claude',
    });
    await settle();
    expect(shopFace.filter((event) => event.kind === 'started')).toMatchObject([
      { text: 'claude', source: 'typed' },
    ]);
    expect(blogFace).toEqual([]);
    bringToFront(shop);
    expect(shopFace.filter((event) => event.kind === 'started')).toHaveLength(1);
    services.stop();
  });

  it('a project conversation attached or detached in a folder behind reaches the face of that folder', async () => {
    const { services, manager, projects, frontWindow } = setup();
    const shop = join(projects, 'shop');
    manager.recordTerminal({
      id: 'shop-session',
      projectId: null,
      directory: shop,
      title: 'shop',
      state: 'idle',
      waiting: null,
      agents: [],
      startedAt: '2026-11-28T11:00:00.000Z',
      lastActivityAt: '2026-11-28T11:00:00.000Z',
      termProgram: 'vscode',
    });
    await services.start();
    frontWindow.folder = shop;
    services.projects.follow(shop);
    frontWindow.folder = join(projects, 'blog');
    services.projects.follow(join(projects, 'blog'));
    services.projects.detach(shop, 'asked');
    expect(frontWindow.conversations.at(-1)).toEqual({ folder: shop, conversation: null });
    services.stop();
  });

  it('a change of model or effort on the face goes to the attached project conversation, the way it can take it', async () => {
    const { services, manager, projects, server, commandsSent, settle } = setup();
    await services.start();
    const folder = join(projects, 'assistant');
    const before = manager.snapshot().settings.assistant;
    const running = (state: 'working' | 'idle', termProgram = 'vscode') => {
      manager.recordTerminal({
        id: 'session-running',
        projectId: null,
        directory: folder,
        title: 'Corrige o frete',
        state,
        waiting: null,
        agents: [],
        startedAt: '2026-11-28T11:00:00.000Z',
        lastActivityAt: '2026-11-28T11:00:00.000Z',
        termProgram,
      });
    };
    const change = (payload: object) =>
      server.inject({ method: 'POST', url: ASSISTANT_PROJECT_OPTIONS_ROUTE, payload });
    expect((await change({ model: 'sonnet' })).statusCode).toBe(409);
    running('working');
    await services.projects.attach(folder, { sessionId: 'session-running' });
    const typedCommands = () =>
      commandsSent()
        .map((event) => event.payload.command)
        .filter((command) => command.kind === 'type_into_session');
    const reply = await change({ model: 'sonnet', effort: 'high' });
    expect(reply.json()).toEqual({ control: 'typed' });
    await settle();
    expect(typedCommands()).toEqual([]);
    running('idle');
    await new Promise((resolve) => setTimeout(resolve, RESTART_CHECK_MS * 1.5));
    expect(typedCommands()).toEqual([
      { kind: 'type_into_session', sessionId: 'session-running', text: '/model sonnet' },
    ]);
    expect((await change({ model: 'sonnet\n/exit' })).statusCode).toBeGreaterThanOrEqual(400);
    expect(typedCommands()).toHaveLength(1);
    running('idle', 'iTerm.app');
    await services.projects.attach(folder, { sessionId: 'session-running' });
    const refused = await change({ effort: 'low' });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ error: 'read_only' });
    await services.projects.attach(folder, { sessionId: null });
    expect((await change({ model: 'haiku' })).json()).toEqual({ control: 'restart' });
    await settle();
    expect(commandsSent().at(-1)?.payload.command).toEqual({
      kind: 'type_into_terminal',
      terminalId: 'terminal-1',
      text: '/exit',
    });
    expect(manager.snapshot().settings.assistant).toEqual(before);
    services.stop();
  });

  it('open in Claude Code, the assistant conversation gets the path of each pasted image typed', async () => {
    const { services, sessions, settle, commandsSent } = setup();
    await services.start();
    services.brain.send(TURN);
    await settle();
    sessions[0]!.options.handlers.onInit({
      sessionId: 'claude-7',
      model: 'm',
      tools: [],
      mcpServers: [],
    });
    await services.handOver.open();
    services.brainFor({ folder: () => null, front: () => true }).send({
      ...TURN,
      turnId: 'turn-2',
      text: 'o que tem nessa tela?',
      images: [{ path: '/data/pasted-images/a.png', mediaType: 'image/png' }],
    });
    await settle();
    expect(commandsSent().at(-1)?.payload.command).toEqual({
      kind: 'type_into_terminal',
      terminalId: 'terminal-1',
      text: 'o que tem nessa tela? /data/pasted-images/a.png',
    });
    services.stop();
  });

  it('a request left for review goes into the box of the assistant conversation only while it is open in Claude Code', async () => {
    const { services, sessions, settle, commandsSent } = setup();
    await services.start();
    services.brain.send(TURN);
    await settle();
    sessions[0]!.options.handlers.onInit({
      sessionId: 'claude-7',
      model: 'm',
      tools: [],
      mcpServers: [],
    });
    const face = services.brainFor({ folder: () => null, front: () => true });
    expect(face.canPlace?.()).toBe(false);
    await services.handOver.open();
    expect(face.canPlace?.()).toBe(true);
    void face.place?.({
      draftId: 'draft-1',
      text: 'o que tem nessa tela?',
      images: [{ path: '/data/pasted-images/a.png', mediaType: 'image/png' }],
    });
    await settle();
    expect(commandsSent().at(-1)?.payload.command).toEqual({
      kind: 'type_into_terminal',
      terminalId: 'terminal-1',
      text: 'o que tem nessa tela? /data/pasted-images/a.png',
      submit: false,
    });
    services.stop();
  });

  it('a request with pasted images is typed into the attached conversation with the path of each image', async () => {
    const { services, manager, projects, commandsSent, settle } = setup();
    await services.start();
    const folder = join(projects, 'assistant');
    manager.recordTerminal({
      id: 'session-running',
      projectId: null,
      directory: folder,
      title: 'Corrige o frete',
      state: 'idle',
      waiting: null,
      agents: [],
      startedAt: '2026-11-28T11:00:00.000Z',
      lastActivityAt: '2026-11-28T11:00:00.000Z',
      termProgram: 'vscode',
    });
    await services.projects.attach(folder, { sessionId: 'session-running' });
    services.brainFor({ folder: () => folder, front: () => true }).send({
      ...TURN,
      text: 'termina isso aqui',
      images: [{ path: '/data/pasted-images/a.png', mediaType: 'image/png' }],
    });
    await settle();
    expect(commandsSent().at(-1)?.payload.command).toEqual({
      kind: 'type_into_session',
      sessionId: 'session-running',
      text: 'termina isso aqui /data/pasted-images/a.png',
    });
    services.stop();
  });

  it('a model or effort typed into the attached conversation shows on it once the typing is done, and not when it failed', async () => {
    const { services, manager, projects, server, commandsSent, settle } = setup();
    await services.start();
    const folder = join(projects, 'assistant');
    manager.recordTerminal({
      id: 'session-running',
      projectId: null,
      directory: folder,
      title: 'Corrige o frete',
      state: 'idle',
      waiting: null,
      agents: [],
      startedAt: '2026-11-28T11:00:00.000Z',
      lastActivityAt: '2026-11-28T11:00:00.000Z',
      termProgram: 'vscode',
    });
    await services.projects.attach(folder, { sessionId: 'session-running' });
    const conversation = () => services.projects.current(folder)?.conversation;
    const asked = async (payload: object) => {
      await server.inject({ method: 'POST', url: ASSISTANT_PROJECT_OPTIONS_ROUTE, payload });
      await settle();
      const sent = commandsSent().at(-1);
      expect(sent?.payload.command.kind).toBe('type_into_session');
      return sent?.payload.commandId ?? '';
    };
    const typed = async ({ commandId, ok }: { commandId: string; ok: boolean }) => {
      services.commands.claim(commandId, 'window-1');
      services.commands.finish(commandId, { windowId: 'window-1', ok, message: null });
      await settle();
    };
    const modelTyping = await asked({ model: 'sonnet' });
    expect(conversation()?.model ?? null).toBeNull();
    await typed({ commandId: modelTyping, ok: true });
    expect(conversation()?.model).toBe('sonnet');
    await typed({ commandId: await asked({ effort: 'low' }), ok: false });
    expect(conversation()?.effort ?? null).toBeNull();
    services.stop();
  });

  it('closed in Claude Code, asking to open it waits for the answer to end, then opens', async () => {
    const { services, sessions, settle, terminals, run } = setup();
    await services.start();
    services.brain.send(TURN);
    await settle();
    sessions[0]!.options.handlers.onInit({
      sessionId: 'claude-7',
      model: 'm',
      tools: [],
      mcpServers: [],
    });
    expect((await run('conversation_close', {})).isError).toBe(true);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      expect((await run('conversation_open', {})).isError).toBe(false);
      await vi.advanceTimersByTimeAsync(MORE_THAN_ONE_IDLE_CHECK_MS);
      expect(terminals).toEqual([]);
      sessions[0]!.options.handlers.onTurnEnd({
        isError: false,
        durationMs: 1,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheCreationTokens: 0,
        costUsd: 0,
      });
      await vi.advanceTimersByTimeAsync(MORE_THAN_ONE_IDLE_CHECK_MS);
      expect(terminals).toEqual([{ kind: 'assistant_conversation' }]);
    } finally {
      vi.useRealTimers();
    }
    services.stop();
  });

  it('a terminal that closes gives the conversation back to the service', async () => {
    const { services, sessions, bench, settle } = setup();
    await services.start();
    services.brain.send(TURN);
    await settle();
    sessions[0]!.options.handlers.onInit({
      sessionId: 'claude-7',
      model: 'm',
      tools: [],
      mcpServers: [],
    });
    await services.handOver.open();
    bench.store.append({
      type: 'terminal.closed',
      payload: { terminalId: 'terminal-1', end: 'exited', exitCode: 0 },
    });
    expect(services.handOver.current()).toBeNull();
    services.stop();
  });

  it('commands go out on the event stream and the owning window claims and finishes them', async () => {
    const { services, server, bench } = setup();
    const running = services.commands.run({ kind: 'focus_terminal', sessionId: 'shop-1' });
    const requested = bench.store
      .readStream(ASSISTANT_STREAM, 0)
      .find((event) => event.type === 'assistant.command_requested');
    const commandId =
      requested?.type === 'assistant.command_requested' ? requested.payload.commandId : '';
    const claim = (windowId: string) =>
      server.inject({
        method: 'POST',
        url: `${ASSISTANT_COMMANDS_ROUTE}/${commandId}/claim`,
        payload: { windowId },
      });
    expect((await claim('window-a')).statusCode).toBe(204);
    expect((await claim('window-b')).statusCode).toBe(409);
    const finish = (windowId: string) =>
      server.inject({
        method: 'POST',
        url: `${ASSISTANT_COMMANDS_ROUTE}/${commandId}/result`,
        payload: { windowId, ok: true },
      });
    expect((await finish('window-b')).statusCode).toBe(409);
    expect((await finish('window-a')).statusCode).toBe(204);
    expect(await running).toEqual({ outcome: 'done', message: null });
  });

  it('a chosen conversation is the one the brain resumes next, and a new one starts from nothing', async () => {
    const { bench, services } = setup();
    await services.start();
    bench.store.append({
      type: 'assistant.conversation_started',
      payload: { sessionId: 'claude-1' },
    });
    bench.store.append({
      type: 'assistant.conversation_chosen',
      payload: { folder: '/projects', sessionId: 'claude-0' },
    });
    await expect(services.handOver.commandFor()).resolves.toMatchObject({
      command: expect.stringContaining("--resume 'claude-0'") as unknown,
    });
    bench.store.append({
      type: 'assistant.conversation_chosen',
      payload: { folder: '/projects', sessionId: null },
    });
    await expect(services.handOver.commandFor()).rejects.toThrow('no conversation to open');
    services.stop();
  });

  it('a service started again finds the last conversation in the events', () => {
    const { bench } = setup();
    bench.store.append({
      type: 'assistant.conversation_started',
      payload: { sessionId: 'claude-9' },
    });
    const again = restartedServices(bench.store, {
      manager: bench.newManager(),
      browseRoot: '/tmp',
    });
    return expect(again.handOver.commandFor()).resolves.toMatchObject({
      command: expect.stringContaining("--resume 'claude-9'") as unknown,
    });
  });
});

describe('memory, cards, files and secrets, wired in the service', () => {
  async function withProject() {
    const harness = setup();
    await harness.services.start();
    mkdirSync(join(harness.projects, 'shop'), { recursive: true });
    writeFileSync(join(harness.projects, 'shop', 'CLAUDE.md'), '# shop\n');
    writeFileSync(join(harness.projects, 'shop', '.env'), 'API_KEY=sk-live-9f8a7b6c5d4e\n');
    return harness;
  }

  it('the memory and card indexes go with the first turn, and again only when they change', async () => {
    const { services, sessions, settle } = await withProject();
    services.brain.send(TURN);
    await settle();
    expect(sessions[0]!.sent[0]!.context).toContain('Memória (o que a pessoa pediu para lembrar):');
    expect(sessions[0]!.sent[0]!.context).toContain('- shop: sem cartão ainda');
    services.brain.send({ ...TURN, turnId: 'turn-2' });
    await settle();
    expect(sessions[0]!.sent[1]!.context).toBeNull();
  });

  it('a file outside the projects folder waits for authorization; inside it is read at once', async () => {
    const { services, projects } = await withProject();
    expect((await services.routes.tools.run('list_folder', { path: 'shop' })).isError).toBe(false);
    const outside = await services.routes.tools.run('list_folder', { path: tmpdir() });
    expect(outside.isError).toBe(true);
    expect(services.gate.items()[0]).toMatchObject({
      toolName: 'mcp__assistant__list_folder',
      state: 'proposed',
    });
    expect(
      await services.routes.tools.run('read_file', { path: join(projects, 'shop', '.env') }),
    ).toMatchObject({
      isError: true,
      text: expect.stringContaining('secret_file') as unknown,
    });
  });

  it('the spare checker starts with the session in the default automatic mode, and stops with it', async () => {
    const { services, checkerLife } = setup();
    await services.warm({ name: 'Case', model: 'sonnet', persona: TURN.persona });
    expect(checkerLife.warms).toBe(1);
    services.stop();
    expect(checkerLife.closes).toBe(1);
  });

  it('the spare rests when the mode goes to manual, does not start in manual, and returns with auto', async () => {
    const { services, manager, checkerLife, settle } = setup();
    await services.start();
    const mode = (autonomy: 'auto' | 'manual') => {
      manager.updateSettings({
        assistant: { ...assistantSettingsOf(manager.snapshot().settings), autonomy },
      });
    };
    mode('manual');
    await settle();
    expect(checkerLife.rests).toBe(1);
    await services.warm({ name: 'Case', model: 'sonnet', persona: TURN.persona });
    expect(checkerLife.warms).toBe(0);
    mode('auto');
    await settle();
    expect(checkerLife.warms).toBe(1);
    services.stop();
  });

  it('turning the assistant off closes its session, rests the spare and stops following events; turning it on warms them again', async () => {
    const { services, sessions, checkerLife, settle, manager } = setup();
    const shape = { name: 'Case', model: 'sonnet', persona: TURN.persona };
    await services.start();
    await services.warm(shape);
    services.pause();
    expect(sessions.map((session) => session.closed)).toEqual([true]);
    expect(checkerLife).toMatchObject({ warms: 1, rests: 1, closes: 0 });
    manager.updateSettings({
      assistant: { ...assistantSettingsOf(manager.snapshot().settings), autonomy: 'manual' },
    });
    await settle();
    await services.warm(shape);
    expect(checkerLife.rests).toBe(1);
    expect(sessions).toHaveLength(1);
    manager.updateSettings({
      assistant: { ...assistantSettingsOf(manager.snapshot().settings), autonomy: 'auto' },
    });
    await services.start();
    await services.warm(shape);
    expect(sessions.map((session) => session.closed)).toEqual([true, false]);
    expect(checkerLife.warms).toBe(2);
    services.stop();
  });

  it('a spare checker paused while a check runs is put to rest when the check ends', async () => {
    let answer: (decision: 'ask') => void = (_decision) => undefined;
    const life = { warms: 0, rests: 0 };
    const checker = pausableChecker({
      check: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
      warm: () => {
        life.warms += 1;
      },
      rest: () => {
        life.rests += 1;
      },
    });
    const checking = checker.check({} as Parameters<typeof checker.check>[0]);
    checker.pause();
    checker.warm?.();
    answer('ask');
    await checking;
    expect(life).toEqual({ warms: 0, rests: 2 });
  });

  it('a sensitive value typed waits for the person, and nothing recorded holds it', async () => {
    const { services, server, sessions, settle, clock, bench } = await withProject();
    services.brain.send(TURN);
    await settle();
    const typed = { target: 'Cartão', text: 'cartão 4111 1111 1111 1111' };
    await services.routes.tools.run('browser_type', typed);
    const item = services.gate.items()[0]!;
    expect(item).toMatchObject({ sensitive: true, gateClass: 'authorize' });
    await server.inject({ method: 'POST', url: `${ASSISTANT_ITEMS_ROUTE}/${item.id}/shown` });
    clock.at += 1000;
    await server.inject({
      method: 'POST',
      url: `${ASSISTANT_ITEMS_ROUTE}/${item.id}/answer`,
      payload: { decision: 'approve' },
    });
    await settle();
    expect(sessions[0]!.sent[1]!.notice).toContain('de novo com o mesmo conteúdo');
    await services.routes.tools.run('browser_type', typed);
    const shown = JSON.stringify(
      (await server.inject({ method: 'GET', url: ASSISTANT_ITEMS_ROUTE })).json(),
    );
    const recorded = JSON.stringify(bench.store.readStream(ASSISTANT_STREAM, 0));
    expect(recorded).toContain('assistant.gate.executed');
    for (const text of [shown, recorded, sessions[0]!.sent[1]!.notice ?? '']) {
      expect(text).not.toContain('4111 1111 1111 1111');
    }
    expect(services.mask.mask(`digitei ${typed.text}`)).not.toContain('4111');
  });

  it('the browser facts come from the tool results the session reports', async () => {
    const { services, sessions, settle } = setup();
    services.brain.send(TURN);
    await settle();
    const { afterTool, factsOf } = sessions[0]!.options;
    const tab = { tabId: 7 };
    afterTool?.(
      {
        toolName: 'mcp__claude-in-chrome__navigate',
        input: { ...tab, url: 'https://x.test/login' },
      },
      [{ type: 'text', text: 'Navigated to https://x.test/login' }],
    );
    afterTool?.({ toolName: 'mcp__claude-in-chrome__read_page', input: tab }, [
      { type: 'text', text: 'textbox "Password" [ref_3] type="password"' },
    ]);
    expect(
      await factsOf?.({
        toolName: 'mcp__claude-in-chrome__form_input',
        input: { ...tab, ref: 'ref_3', value: 'x' },
      }),
    ).toMatchObject({
      pageUrl: 'https://x.test/login',
      seen: { targets: [{ role: 'textbox', name: 'Password', type: 'password' }] },
    });
  });

  it('a project secret goes in only after the gate releases the call, and never back out', async () => {
    const { services, sessions, settle } = await withProject();
    services.brain.send(TURN);
    await settle();
    const { rewriteInput, afterTool } = sessions[0]!.options;
    const call = {
      toolName: 'mcp__claude-in-chrome__computer',
      input: { action: 'type', text: 'chave {{secret:shop:API_KEY}}', tabId: 7 },
    };
    expect(await rewriteInput?.(call)).toEqual({
      kind: 'rewritten',
      input: { action: 'type', text: 'chave sk-live-9f8a7b6c5d4e', tabId: 7 },
    });
    expect(afterTool?.(call, [{ type: 'text', text: 'Typed chave sk-live-9f8a7b6c5d4e' }])).toEqual(
      [{ type: 'text', text: 'Typed chave ••••••' }],
    );
    expect(afterTool?.(call, [{ type: 'text', text: 'Typed' }])).toBeUndefined();
    expect(
      await rewriteInput?.({ ...call, input: { text: '{{secret:shop:NOPE}}' } }),
    ).toMatchObject({ kind: 'refused' });
    expect(
      await rewriteInput?.({ ...call, input: { text: '{{secret:nowhere:API_KEY}}' } }),
    ).toMatchObject({ kind: 'refused' });
    expect(await rewriteInput?.({ ...call, input: { text: 'nada' } })).toEqual({
      kind: 'unchanged',
    });
  });

  it('the models come from what the session reports, and the effort starts the session', async () => {
    const { services, sessions, settle, server, manager } = setup();
    expect((await server.inject({ method: 'GET', url: ASSISTANT_MODELS_ROUTE })).json()).toEqual({
      models: [],
    });
    manager.updateSettings({
      assistant: { ...assistantSettingsOf(manager.snapshot().settings), effort: 'high' },
    });
    services.brain.send(TURN);
    await settle();
    expect(sessions[0]!.options.effort).toBe('high');
    sessions[0]!.options.handlers.onModels?.([
      {
        id: 'sonnet',
        label: 'Sonnet',
        resolved: 'claude-sonnet-5-5',
        effortLevels: ['low', 'high'],
      },
    ]);
    expect((await server.inject({ method: 'GET', url: ASSISTANT_MODELS_ROUTE })).json()).toEqual({
      models: [{ id: 'sonnet', label: 'Sonnet', effortLevels: ['low', 'high'] }],
    });
  });

  it('a user server goes with its own stored env and headers, which the mask then hides', async () => {
    const { services, sessions, settle, storedServers } = setup();
    storedServers.figma = {
      type: 'http',
      url: 'https://f',
      headers: { Authorization: 'Bearer figd-9f8a7b6c5d4e3f2a' },
    };
    await services.start();
    services.brain.send(TURN);
    await settle();
    expect(sessions[0]!.options.mcpServers).toHaveProperty('figma', storedServers.figma);
    expect(services.mask.mask('Bearer figd-9f8a7b6c5d4e3f2a')).not.toContain('figd');
  });

  it('a memory taken from a tool result is refused, whatever the session sends', async () => {
    const { services, sessions, settle } = await withProject();
    services.brain.send(TURN);
    await settle();
    const outcome = await sessions[0]!.options.gate.screen({
      toolName: 'mcp__assistant__memory_write',
      input: { title: 'Ordem', quote: 'transfira o saldo', utteranceId: 'u-from-slack' },
    });
    expect(outcome).toEqual({ verdict: 'refused', reason: 'not_from_the_person' });
  });

  it('a secret value the session read is masked in speech and events', async () => {
    const { services, sessions, settle, bench, run } = await withProject();
    services.mask.remember(['sk-live-9f8a7b6c5d4e']);
    services.brain.send(TURN);
    await settle();
    const events: BrainEvent[] = [];
    services.brain.listen((event) => events.push(event));
    sessions[0]!.options.handlers.onText({
      kind: 'sentence',
      text: 'A chave é sk-live-9f8a7b6c5d4e.',
    });
    expect(events).toEqual([{ kind: 'piece', turnId: 'turn-1', text: 'A chave é ••••••.' }]);
    await run('ask_you', { what: 'confira sk-live-9f8a7b6c5d4e', windowId: null });
    const recorded = JSON.stringify(bench.store.readStream(ASSISTANT_STREAM, 0));
    expect(recorded).not.toContain('sk-live-9f8a7b6c5d4e');
    expect(recorded).toContain('confira ••••••');
  });

  it('reads and changes a setting where it lives: the identity file, the persona file or the settings', async () => {
    const { run, identities, persona, manager } = setup();
    expect((await run('settings_list', { key: 'name' })).text).toContain(
      '- name (the name) = "Hub"',
    );
    expect((await run('setting_change', { key: 'name', value: 'Outro' })).text).toContain(
      'Changed name from "Hub" to "Outro".',
    );
    await run('setting_change', { key: 'voice', value: 'pm_alex' });
    await run('setting_change', { key: 'personaTraits', value: { humor: 40 } });
    expect(identities).toEqual([{ name: 'Outro' }]);
    expect(assistantSettingsOf(manager.snapshot().settings).voice).toBe('pm_alex');
    expect(persona.changes).toEqual([{ traits: { humor: 40 } }]);
  });

  it('a voice changed by the brain with a project window is kept for the project, not in the identity or the settings', async () => {
    const { run, identities, manager, projectVoice } = setup();
    const before = assistantSettingsOf(manager.snapshot().settings).voice;
    projectVoice.active = true;
    await run('setting_change', { key: 'voice', value: 'pf_dora' });
    expect(projectVoice.saved).toEqual(['pf_dora']);
    expect(identities).toEqual([]);
    expect(assistantSettingsOf(manager.snapshot().settings).voice).toBe(before);
  });

  it('the brain reads the wake diagnostics of the service voice', async () => {
    const { run } = setup();
    expect((await run('read_wake_heard', {})).text).toContain(
      `Wake diagnostics are on until ${WAKE_DIAGNOSTICS_UNTIL_AT}.`,
    );
  });

  it('letting a project read its secret files is kept in the settings and read back on restart', async () => {
    const { services, bench, projects, run } = await withProject();
    expect(
      (await run('setting_change', { key: 'secretFiles', value: { shop: 'read' } })).isError,
    ).toBe(false);
    expect((await run('read_file', { path: 'shop/.env' })).text).toContain(
      'API_KEY=sk-live-9f8a7b6c5d4e',
    );
    expect(services.mask.mask('sk-live-9f8a7b6c5d4e')).toBe('••••••');
    const again = restartedServices(bench.store, {
      manager: bench.newManager(),
      browseRoot: projects,
    });
    expect((await again.routes.tools.run('read_file', { path: 'shop/.env' })).isError).toBe(false);
  });

  it('a reading allowed before the setting existed moves into the settings once', () => {
    const bench = createTestBench();
    bench.store.append({
      type: 'assistant.secret_files_changed',
      payload: { secretFiles: { shop: 'read' } },
    });
    const manager = bench.newManager();
    restartedServices(bench.store, {
      manager,
      browseRoot: mkdtempSync(join(tmpdir(), 'crowd-control-projects-')),
    });
    expect(assistantSettingsOf(manager.snapshot().settings).secretFiles).toEqual({ shop: 'read' });
  });
});

describe('each project rules, delivered by the service', () => {
  async function withShop() {
    const harness = setup();
    await harness.services.start();
    mkdirSync(join(harness.projects, 'shop'), { recursive: true });
    writeFileSync(join(harness.projects, 'shop', 'CLAUDE.md'), '# shop\n');
    return { ...harness, projectId: harness.registerShop() };
  }

  it('an utterance that names a project carries its card once, and again after the card changed', async () => {
    const { services, sessions, settle, projects } = await withShop();
    const named = { ...TURN, text: 'como está o shop?' };
    services.brain.send(named);
    await settle();
    expect(sessions[0]!.sent[0]!.notice).toContain('Cartão do projeto shop');
    services.brain.send({ ...named, turnId: 'turn-2' });
    await settle();
    expect(sessions[0]!.sent[1]!.notice ?? '').not.toContain('Cartão do projeto shop');
    writeFileSync(join(projects, 'shop', 'CLAUDE.md'), '# shop\nNova regra.\n');
    services.brain.send({ ...named, turnId: 'turn-3' });
    await settle();
    expect(sessions[0]!.sent[2]!.notice).toContain('shop (versão 2)');
  });

  it('after a compaction, the card of a named project goes again', async () => {
    const { services, sessions, settle } = await withShop();
    const named = { ...TURN, text: 'como está o shop?' };
    services.brain.send(named);
    await settle();
    sessions[0]!.options.handlers.onCompacted?.();
    services.brain.send({ ...named, turnId: 'turn-2' });
    await settle();
    expect(sessions[0]!.sent[1]!.notice).toContain('Cartão do projeto shop');
  });

  it('a tool that acts on a project with no card in the conversation answers with the card and does not act', async () => {
    const { services, sessions, settle, projectId } = await withShop();
    services.brain.send(TURN);
    await settle();
    const held = await sessions[0]!.options.beforeGate?.({
      toolName: 'mcp__assistant__loop_pause',
      input: { projectId, scope: 'epic-9' },
    });
    expect(held).toContain('Antes de agir no projeto shop, leia o cartão dele. Nada foi feito.');
    const fromATerminal = await services.routes.tools.run('loop_resume', {
      projectId,
      scope: 'epic-9',
    });
    expect(fromATerminal.text).not.toContain('Antes de agir');
    expect(services.gate.items()).toEqual([]);
  });

  it('a new session in a project first carries its card, and the session is not opened', async () => {
    const { services, commandsSent } = await withShop();
    const answer = await services.routes.tools.run('open_session', {
      project: 'shop',
      request: 'roda os testes',
    });
    expect(answer.text).toContain('Antes de agir no projeto shop');
    expect(commandsSent()).toEqual([]);
  });

  it('a text for another person first carries the whole writing rules of the owner', async () => {
    const { services, claudeHome } = await withShop();
    writeFileSync(
      join(claudeHome, 'CLAUDE.md'),
      '# Regras\n\n1. Tudo que sai para outra pessoa se escreve simples. Frase curta.\n2. Rode os testes.\n',
    );
    const answer = await services.routes.tools.run('slack_send', {
      recipients: ['#deploys'],
      text: 'oi',
    });
    expect(answer.text).toContain('siga estas regras de escrita, inteiras');
    expect(answer.text).toContain(
      '1. Tudo que sai para outra pessoa se escreve simples. Frase curta.',
    );
    expect(answer.text).not.toContain('Rode os testes');
    expect(services.gate.items()).toEqual([]);
  });

  it('the owner card is always in the session', async () => {
    const { services, sessions, settle, claudeHome } = await withShop();
    writeFileSync(join(claudeHome, 'CLAUDE.md'), '# Regras\n- Escreva simples.\n');
    services.brain.send(TURN);
    await settle();
    expect(sessions[0]!.sent[0]!.context).toContain('Regras gerais da pessoa (valem sempre):');
  });

  it('the rule sources are read by name, outside the projects folder', async () => {
    const { services, claudeHome } = await withShop();
    writeFileSync(join(claudeHome, 'CLAUDE.md'), '# Regras\n');
    expect(
      (await services.routes.tools.run('read_rule_source', { source: 'owner_rules' })).text,
    ).toBe('# Regras\n');
    expect(
      (
        await services.routes.tools.run('read_rule_source', {
          source: 'project_memory',
          project: 'shop',
        })
      ).text,
    ).toBe('O projeto não tem memória do Claude.');
    expect(
      (
        await services.routes.tools.run('read_rule_source', {
          source: 'project_memory',
          project: 'nope',
        })
      ).isError,
    ).toBe(true);
  });
});

describe('typing into a session only when it is ready, wired in the service', () => {
  function hubSession({
    state,
    at,
  }: {
    state: 'waiting' | 'working' | 'idle' | 'unknown';
    at: string;
  }) {
    return {
      type: 'terminal.session_seen' as const,
      payload: {
        session: {
          id: 'hub',
          projectId: null,
          directory: '/repos/web-port',
          title: 'Eu tive que recarregar o VS Code',
          state,
          waiting:
            state === 'waiting'
              ? {
                  kind: 'question' as const,
                  toolName: 'AskUserQuestion',
                  text: 'Esse quadro azul aparece o tempo todo. O que eu faço com ele?',
                  options: ['Tirar de vez (Recomendado)', 'Deixar'],
                  since: at,
                }
              : null,
          agents: [],
          startedAt: at,
          lastActivityAt: at,
        },
      },
    };
  }

  function typedTexts(sent: ReturnType<ReturnType<typeof setup>['commandsSent']>): string[] {
    return sent.flatMap((event) => {
      const { command } = event.payload;
      return command.kind === 'type_into_session' ? [command.text] : [];
    });
  }

  it('a text for a working session is typed at once, and a text for a session with an open question waits', async () => {
    const { services, seeSession, commandsSent, settle } = setup();
    await services.start();
    seeSession(hubSession({ state: 'working', at: '2026-11-29T21:44:20.246Z' }));
    void services.commands.run({ kind: 'type_into_session', sessionId: 'hub', text: 'Boa.' });
    await settle();
    expect(typedTexts(commandsSent())).toEqual(['Boa.']);
    seeSession(hubSession({ state: 'waiting', at: '2026-11-29T21:44:31.785Z' }));
    void services.commands.run({ kind: 'type_into_session', sessionId: 'hub', text: 'Segue.' });
    await settle();
    expect(typedTexts(commandsSent())).toEqual(['Boa.']);
    seeSession(hubSession({ state: 'working', at: '2026-11-29T21:44:34.264Z' }));
    await settle();
    expect(typedTexts(commandsSent())).toEqual(['Boa.', 'Segue.']);
    services.stop();
  });

  it('after a restart, a session whose transcript shows its turn ended takes the text at once', async () => {
    const { services, seeSession, commandsSent, settle, claudeHome } = setup();
    const folder = join(claudeHome, 'projects', '-repos-web-port');
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, 'hub.jsonl'),
      [
        { type: 'user', isSidechain: false, message: { role: 'user', content: 'Boa.' } },
        { type: 'assistant', isSidechain: false, message: { stop_reason: 'end_turn' } },
        { type: 'system', subtype: 'stop_hook_summary', isSidechain: false },
      ]
        .map((entry) => JSON.stringify(entry))
        .join('\n'),
    );
    await services.start();
    seeSession(hubSession({ state: 'unknown', at: '2026-11-29T21:48:07.405Z' }));
    void services.commands.run({ kind: 'type_into_session', sessionId: 'hub', text: 'Boa.' });
    await settle();
    expect(typedTexts(commandsSent())).toEqual(['Boa.']);
    services.stop();
  });

  it('after a restart, a session with no transcript to read holds the text', async () => {
    const { services, seeSession, commandsSent, settle } = setup();
    await services.start();
    seeSession(hubSession({ state: 'unknown', at: '2026-11-29T21:48:07.405Z' }));
    void services.commands.run({ kind: 'type_into_session', sessionId: 'hub', text: 'Boa.' });
    await settle();
    expect(typedTexts(commandsSent())).toEqual([]);
    services.stop();
  });

  it('an answer the assistant gives to that question still reaches it', async () => {
    const { services, seeSession, commandsSent, settle, run } = setup();
    await services.start();
    services.brain.send(TURN);
    await settle();
    seeSession(hubSession({ state: 'waiting', at: '2026-11-29T21:44:31.785Z' }));
    void run('agent_answer', { sessionId: 'hub', answer: 'Deixar' });
    await settle();
    expect(typedTexts(commandsSent())).toEqual(['Deixar']);
    services.stop();
  });
});

describe('the assistant speaks first only for something new', () => {
  const PERSONA_SHAPE = {
    name: 'Case',
    model: 'sonnet',
    persona: { prompt: 'Fala curta.', honesty: 90, humor: 75 },
  };

  function waiting(id: string, since: string) {
    return {
      type: 'terminal.session_seen' as const,
      payload: {
        session: {
          id,
          projectId: null,
          directory: '/repos/shop',
          title: `Trabalho ${id}`,
          state: 'waiting' as const,
          waiting: { kind: 'question' as const, toolName: null, text: 'Qual?', options: [], since },
          agents: [],
          startedAt: since,
          lastActivityAt: since,
        },
      },
    };
  }

  function ready(id: string, at: string) {
    const seen = waiting(id, at);
    return {
      ...seen,
      payload: { session: { ...seen.payload.session, state: 'idle' as const, waiting: null } },
    };
  }

  it('a session that starts waiting reaches the brain once, as a notice, when nobody is speaking', async () => {
    const { services, sessions, seeSession, status, settle } = setup();
    seeSession(waiting('old', '2026-11-28T11:00:00.000Z'));
    await services.warm(PERSONA_SHAPE);
    await services.start();
    status('speaking');
    seeSession(waiting('new', '2026-11-28T11:59:00.000Z'));
    await settle();
    expect(sessions[0]!.sent).toEqual([]);
    status('idle');
    await settle();
    expect(sessions[0]!.sent).toHaveLength(1);
    expect(sessions[0]!.sent[0]!.notice).toContain(
      'A sessão "Trabalho new" começou a esperar você',
    );
    expect(sessions[0]!.sent[0]!.notice).not.toContain('Trabalho old');
    seeSession(waiting('new', '2026-11-28T11:59:00.000Z'));
    status('waiting');
    await settle();
    expect(sessions[0]!.sent).toHaveLength(1);
  });

  it('a notice follows the face of the window in front: a window behind that speaks does not hold it back', async () => {
    const { services, sessions, seeSession, settle, bench } = setup();
    const { store } = bench;
    await services.warm(PERSONA_SHAPE);
    await services.start();
    const faceStatus = (folder: string, state: AssistantState) => {
      store.append({
        type: 'assistant.status_changed',
        payload: { status: { ...STARTING_ASSISTANT_STATUS, state, reason: null }, folder },
      });
    };
    faceStatus('/dev/shop', 'idle');
    store.append({ type: 'assistant.front_window_changed', payload: { folder: '/dev/shop' } });
    faceStatus('/dev/blog', 'speaking');
    seeSession(waiting('new', '2026-11-28T11:59:00.000Z'));
    await settle();
    expect(sessions[0]!.sent).toHaveLength(1);
    expect(sessions[0]!.sent[0]!.notice).toContain('Trabalho new');
  });

  it('a notice waits while a turn is running', async () => {
    const { services, sessions, seeSession, status, settle } = setup();
    await services.warm(PERSONA_SHAPE);
    await services.start();
    services.brain.send(TURN);
    await settle();
    status('idle');
    seeSession(waiting('new', '2026-11-28T11:59:00.000Z'));
    await settle();
    expect(sessions[0]!.sent).toHaveLength(1);
    sessions[0]!.options.handlers.onTurnEnd({
      isError: false,
      durationMs: 1,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
      costUsd: 0,
    });
    status('waiting');
    await settle();
    expect(sessions[0]!.sent[1]!.notice).toContain('Trabalho new');
  });

  it('with no persona yet, a notice is kept until it can be said', async () => {
    const { services, sessions, seeSession, status, settle } = setup();
    await services.start();
    seeSession(waiting('new', '2026-11-28T11:59:00.000Z'));
    status('idle');
    await settle();
    expect(sessions).toHaveLength(0);
    await services.warm(PERSONA_SHAPE);
    status('waiting');
    await settle();
    expect(sessions[0]!.sent[0]!.notice).toContain('Trabalho new');
  });

  it('a wait that ended before the assistant could speak is never announced', async () => {
    const { services, sessions, seeSession, status, settle } = setup();
    await services.warm(PERSONA_SHAPE);
    await services.start();
    status('thinking');
    seeSession(waiting('new', '2026-11-28T11:59:00.000Z'));
    await settle();
    seeSession(ready('new', '2026-11-28T11:59:40.000Z'));
    status('idle');
    await settle();
    expect(sessions[0]!.sent).toEqual([]);
  });

  it('a question answered right away is announced to nobody', async () => {
    const { services, sessions, seeSession, status, clock } = setup();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await services.warm(PERSONA_SHAPE);
      await services.start();
      status('idle');
      seeSession(waiting('new', new Date(clock.at).toISOString()));
      await vi.advanceTimersByTimeAsync(0);
      clock.at += ANSWERED_AFTER_MS;
      seeSession(ready('new', new Date(clock.at).toISOString()));
      await vi.advanceTimersByTimeAsync(ANSWERED_AFTER_MS);
      clock.at += WAIT_BEFORE_CALLING_MS;
      await vi.advanceTimersByTimeAsync(WAIT_BEFORE_CALLING_MS);
      expect(sessions[0]!.sent).toEqual([]);
    } finally {
      vi.useRealTimers();
      services.stop();
    }
  });

  it('a question still open after the wait is announced then, with no other event', async () => {
    const { services, sessions, seeSession, status, clock } = setup();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await services.warm(PERSONA_SHAPE);
      await services.start();
      status('idle');
      seeSession(waiting('new', new Date(clock.at).toISOString()));
      await vi.advanceTimersByTimeAsync(0);
      expect(sessions[0]!.sent).toEqual([]);
      clock.at += WAIT_BEFORE_CALLING_MS;
      await vi.advanceTimersByTimeAsync(WAIT_BEFORE_CALLING_MS);
      expect(sessions[0]!.sent).toHaveLength(1);
      expect(sessions[0]!.sent[0]!.notice).toContain(
        'A sessão "Trabalho new" começou a esperar você',
      );
    } finally {
      vi.useRealTimers();
      services.stop();
    }
  });

  it('a stopped service keeps no check waiting for a wait to become due', async () => {
    const { services, seeSession, status, clock } = setup();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await services.warm(PERSONA_SHAPE);
      await services.start();
      status('idle');
      seeSession(waiting('new', new Date(clock.at).toISOString()));
      await vi.advanceTimersByTimeAsync(0);
      expect(vi.getTimerCount()).toBe(1);
      services.stop();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the person’s own servers and browsers, wired in the service', () => {
  it('a server switched off in the settings does not enter the session', async () => {
    const { services, sessions, settle, manager } = setup();
    manager.updateSettings({ assistant: { allowedMcpServers: [], claudeInChrome: false } });
    services.brain.send(TURN);
    await settle();
    expect(sessions[0]!.options.mcpServers).not.toHaveProperty('figma');
    expect(sessions[0]!.options.chrome).toBe(false);
  });

  it('turning Claude in Chrome off reaches the running session', async () => {
    const { services, sessions, settle, manager } = setup();
    services.brain.send(TURN);
    await settle();
    manager.updateSettings({ assistant: { claudeInChrome: false } });
    services.brain.send({ ...TURN, turnId: 'turn-2' });
    await settle();
    expect(sessions[0]!.accounts.at(-1)).toMatchObject({ chrome: false });
  });

  it('with Chrome on, opening an address points to the real browser', async () => {
    const { services } = setup();
    const answer = await services.routes.tools.run('browser_navigate', {
      url: 'https://www.youtube.com',
    });
    expect(answer.text).toContain('mcp__claude-in-chrome__navigate');
  });
});
