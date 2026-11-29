import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BrainEvent } from '@crowd-control/assistant-runtime';
import type {
  AssistantCommand,
  DomainEvent,
  EventEnvelope,
  ProjectSession,
  TerminalPurpose,
  TerminalSession,
} from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import type { CommandResult } from './command-channel.ts';
import {
  type AttachOutcome,
  createProjectConversations,
  NOT_IN_VSCODE,
  STILL_OPEN_ELSEWHERE,
} from './project-conversation.ts';
import { projectHistory, titleOfTranscript, transcriptsFolderOf } from './project-history.ts';
import { createTerminalBrain } from './terminal-brain.ts';
import { PROJECT_VOICE_RULE } from './terminal-prompts.ts';

const SECRET = 'hook-secret-0123456789-abcdefghijklmnopqrstuvwxyz';
const TURN = { name: 'Vega', model: 'opus', persona: { prompt: '', honesty: 90, humor: 75 } };

function session(overrides: Partial<TerminalSession>): TerminalSession {
  return {
    id: 'session-running',
    projectId: null,
    directory: '/dev/shop',
    title: 'Corrige o frete',
    state: 'idle',
    waiting: null,
    agents: [],
    startedAt: '2026-11-29T10:00:00.000Z',
    lastActivityAt: '2026-11-29T10:05:00.000Z',
    termProgram: 'vscode',
    ...overrides,
  };
}

function attachedFrom(outcome: AttachOutcome) {
  if ('refused' in outcome) throw new Error(outcome.message);
  return outcome;
}

function envelope(event: DomainEvent): EventEnvelope {
  return { ...event, id: 1, stream: 'terminals', at: '' };
}

function bench(
  options: {
    sessions?: TerminalSession[];
    history?: ProjectSession[];
    claimed?: boolean;
    alive?: (pid: number) => boolean;
  } = {},
) {
  const dataDirectory = mkdtempSync(join(tmpdir(), 'project-conversation-'));
  const events: DomainEvent[] = [];
  const purposes: TerminalPurpose[] = [];
  const commands: AssistantCommand[] = [];
  const brainEvents: BrainEvent[] = [];
  const result: CommandResult =
    options.claimed === false
      ? { outcome: 'expired', message: null }
      : { outcome: 'done', message: null };
  const channel = {
    run: (command: AssistantCommand) => {
      commands.push(command);
      return Promise.resolve(result);
    },
  };
  let lastCommand = '';
  const projects = createProjectConversations({
    dataDirectory,
    hookUrl: 'http://127.0.0.1:4317/hooks/project-conversation',
    hookSecret: SECRET,
    configDirectoryOf: () => '/accounts/work',
    sessionOptions: () => ({ model: 'opus', effort: 'medium' }),
    openTerminal: (purpose) => {
      purposes.push(purpose);
      const built = purpose.kind === 'project_conversation' ? projects.commandFor(purpose) : null;
      lastCommand = built?.command ?? '';
      return Promise.resolve({
        terminalId: `terminal-${String(purposes.length)}`,
        command: lastCommand,
        directory: built?.directory ?? '',
      });
    },
    commands: channel,
    record: (event) => events.push(event),
    sessions: () => options.sessions ?? [],
    ...(options.alive === undefined ? {} : { isAlive: options.alive }),
    history: () => options.history ?? [],
    brainFor: ({ target, seen }) =>
      createTerminalBrain({
        target,
        commands: channel,
        gate: { startTurn: () => undefined, items: () => [] },
        utteranceFor: () => null,
        noticeFor: () => Promise.resolve(null),
        waitsForYou: () => false,
        seen,
        every: () => () => undefined,
      }),
    newToken: () => 'token-1',
  });
  projects.listen((event) => brainEvents.push(event));
  const settle = () =>
    new Promise((resolve) => {
      setImmediate(resolve);
    });
  return {
    projects,
    dataDirectory,
    events,
    purposes,
    commands,
    brainEvents,
    settle,
    command: () => lastCommand,
  };
}

describe('the conversations a folder offers', () => {
  it('lists the sessions running in the folder first, then the history without repeating them', () => {
    const { projects } = bench({
      sessions: [
        session({}),
        session({ id: 'session-iterm', termProgram: 'iTerm.app', title: null }),
        session({ id: 'other-folder', directory: '/dev/blog' }),
      ],
      history: [
        { sessionId: 'session-running', title: 'x', lastActivityAt: '', place: 'history' },
        { sessionId: 'session-old', title: 'Deploy', lastActivityAt: '', place: 'history' },
      ],
    });
    expect(projects.list('/dev/shop')).toEqual({
      folder: '/dev/shop',
      attached: null,
      sessions: [
        {
          sessionId: 'session-running',
          title: 'Corrige o frete',
          lastActivityAt: '2026-11-29T10:05:00.000Z',
          place: 'vscode',
        },
        {
          sessionId: 'session-iterm',
          title: null,
          lastActivityAt: '2026-11-29T10:05:00.000Z',
          place: 'elsewhere',
        },
        { sessionId: 'session-old', title: 'Deploy', lastActivityAt: '', place: 'history' },
      ],
    });
  });

  it('the history comes from the transcripts folder of the account, newest first, with a title', () => {
    const config = mkdtempSync(join(tmpdir(), 'project-history-'));
    const folder = mkdtempSync(join(tmpdir(), 'project-folder-'));
    const transcripts = transcriptsFolderOf(config, folder);
    mkdirSync(transcripts, { recursive: true });
    writeFileSync(
      join(transcripts, 'older.jsonl'),
      `${JSON.stringify({ type: 'user', message: { role: 'user', content: 'Corrige o frete da loja' } })}\n`,
    );
    writeFileSync(
      join(transcripts, 'newer.jsonl'),
      `${JSON.stringify({ type: 'summary', summary: 'Deploy da revisão' })}\n`,
    );
    const listed = projectHistory({ configDirectory: config, folder }, 10);
    expect(listed.map((each) => each.sessionId).sort()).toEqual(['newer', 'older']);
    expect(listed.find((each) => each.sessionId === 'older')?.title).toBe(
      'Corrige o frete da loja',
    );
    expect(
      titleOfTranscript(`${JSON.stringify({ type: 'custom-title', customTitle: 'Frete' })}\n`),
    ).toBe('Frete');
  });
});

describe('a project conversation the service opens', () => {
  it('a new one is Claude Code in the folder, with our hooks, the voice rule and the session values', async () => {
    const { projects, purposes, commands, events, command, dataDirectory } = bench();
    const { attached, opened } = attachedFrom(
      await projects.attach('/dev/shop', { sessionId: null }),
    );
    expect(purposes).toEqual([
      { kind: 'project_conversation', folder: '/dev/shop', sessionId: null },
    ]);
    expect(command()).toContain('claude --settings');
    expect(command()).not.toContain('--resume');
    expect(command()).not.toContain('--mcp-config');
    expect(command()).toContain(PROJECT_VOICE_RULE);
    expect(command()).toContain("--model 'opus' --effort 'medium'");
    expect(command()).toContain("CLAUDE_CONFIG_DIR='/accounts/work'");
    const curl = readFileSync(join(dataDirectory, 'project-hook-curl-token-1.conf'), 'utf8');
    expect(curl).toContain('url = "http://127.0.0.1:4317/hooks/project-conversation/token-1"');
    expect(commands).toEqual([
      { kind: 'open_terminal', terminalId: 'terminal-1', directory: '/dev/shop' },
    ]);
    expect(opened).toEqual({ terminalId: 'terminal-1', inVsCode: true, command: command() });
    expect(attached).toMatchObject({ origin: 'opened', terminalId: 'terminal-1', canType: true });
    expect(events.at(-1)).toEqual({
      type: 'assistant.project_conversation_attached',
      payload: attached,
    });
  });

  it('when no VS Code window claims the terminal, the command to run by hand is offered', async () => {
    const { projects, command } = bench({ claimed: false });
    const { opened } = attachedFrom(await projects.attach('/dev/shop', { sessionId: null }));
    expect(opened).toEqual({ terminalId: 'terminal-1', inVsCode: false, command: command() });
  });

  it('one from the history is resumed, and a spoken request is typed into its terminal', async () => {
    const { projects, command, commands, settle } = bench();
    await projects.attach('/dev/shop', { sessionId: 'session-old' });
    expect(command()).toContain("--resume 'session-old'");
    projects
      .current('/dev/shop')
      ?.brain.send({ ...TURN, turnId: 'voice-1', text: 'roda os testes' });
    await settle();
    expect(commands.at(-1)).toEqual({
      kind: 'type_into_terminal',
      terminalId: 'terminal-1',
      text: 'roda os testes',
    });
  });

  it('its hooks name the session, and its end lets the conversation go and removes its files', async () => {
    const { projects, events, dataDirectory } = bench();
    await projects.attach('/dev/shop', { sessionId: null });
    const target = projects.hookTarget('token-1');
    expect(projects.hookTarget('another')).toBeNull();
    target?.sessionSeen?.('session-new');
    expect(projects.current('/dev/shop')?.conversation.sessionId).toBe('session-new');
    expect(events.at(-1)).toMatchObject({
      type: 'assistant.project_conversation_attached',
      payload: { sessionId: 'session-new' },
    });
    target?.ended();
    expect(projects.current('/dev/shop')).toBeNull();
    expect(events.at(-1)).toEqual({
      type: 'assistant.project_conversation_detached',
      payload: { folder: '/dev/shop', reason: 'session_ended' },
    });
    expect(existsSync(join(dataDirectory, 'project-hooks-token-1.json'))).toBe(false);
  });

  it('its terminal closing lets it go', async () => {
    const { projects, events } = bench();
    await projects.attach('/dev/shop', { sessionId: null });
    projects.watch(
      envelope({
        type: 'terminal.closed',
        payload: { terminalId: 'terminal-1', end: 'exited', exitCode: 0 },
      }),
    );
    expect(events.at(-1)).toMatchObject({
      type: 'assistant.project_conversation_detached',
      payload: { reason: 'terminal_closed' },
    });
  });
});

describe('a project conversation already running', () => {
  it('in a VS Code terminal it is followed through the observation hooks and typed into by its session', async () => {
    const { projects, purposes, brainEvents, commands, settle } = bench({
      sessions: [session({})],
    });
    const { attached, opened } = attachedFrom(
      await projects.attach('/dev/shop', { sessionId: 'session-running' }),
    );
    expect(purposes).toEqual([]);
    expect(opened).toBeNull();
    expect(attached).toMatchObject({ origin: 'running', canType: true, title: 'Corrige o frete' });
    projects.observed({
      hook_event_name: 'UserPromptSubmit',
      session_id: 'session-running',
      prompt: 'e o deploy?',
      permission_mode: 'auto',
    });
    await settle();
    expect(brainEvents).toEqual([
      { kind: 'started', turnId: 'terminal-typed-1', text: 'e o deploy?', source: 'typed' },
    ]);
    projects.observed({
      hook_event_name: 'Stop',
      session_id: 'session-running',
      last_assistant_message: 'O deploy está verde.',
    });
    expect(brainEvents.at(-2)).toEqual({
      kind: 'piece',
      turnId: 'terminal-typed-1',
      text: 'O deploy está verde.',
    });
    expect(brainEvents.at(-1)).toEqual({
      kind: 'done',
      turnId: 'terminal-typed-1',
      waitsForYou: false,
    });
    projects.observed({
      hook_event_name: 'UserPromptSubmit',
      session_id: 'someone-else',
      prompt: 'x',
    });
    expect(brainEvents).toHaveLength(3);
    projects.current('/dev/shop')?.brain.send({ ...TURN, turnId: 'voice-1', text: 'para' });
    await settle();
    expect(commands.at(-1)).toEqual({
      kind: 'type_into_session',
      sessionId: 'session-running',
      text: 'para',
    });
  });

  it('a permission prompt on its screen marks it as waiting in its terminal until the session moves on', async () => {
    const { projects, events } = bench({ sessions: [session({})] });
    attachedFrom(await projects.attach('/dev/shop', { sessionId: 'session-running' }));
    const seen = (waiting: TerminalSession['waiting']) => {
      projects.watch(
        envelope({ type: 'terminal.session_seen', payload: { session: session({ waiting }) } }),
      );
    };
    seen({ kind: 'permission', toolName: 'Bash', text: 'rm -rf build', options: [], since: '' });
    expect(projects.current('/dev/shop')?.conversation.waitingInTerminal).toBe(true);
    seen(null);
    expect(projects.current('/dev/shop')?.conversation.waitingInTerminal).toBe(false);
    expect(
      events
        .filter((event) => event.type === 'assistant.project_conversation_attached')
        .map((event) => (event.payload as { waitingInTerminal?: boolean }).waitingInTerminal),
    ).toEqual([undefined, true, false]);
  });

  it('the hooks from inside its subagents never start or close its turn', async () => {
    const { projects, brainEvents, settle } = bench({ sessions: [session({})] });
    attachedFrom(await projects.attach('/dev/shop', { sessionId: 'session-running' }));
    projects.observed({
      hook_event_name: 'UserPromptSubmit',
      session_id: 'session-running',
      prompt: 'e o deploy?',
    });
    await settle();
    for (const hook_event_name of ['UserPromptSubmit', 'Stop']) {
      projects.observed({
        hook_event_name,
        session_id: 'session-running',
        agent_id: 'agent-1',
        prompt: 'tarefa do agente',
        last_assistant_message: 'Terminei a minha parte.',
      });
    }
    await settle();
    expect(brainEvents).toEqual([
      { kind: 'started', turnId: 'terminal-typed-1', text: 'e o deploy?', source: 'typed' },
    ]);
  });

  it('outside VS Code it is followed, but a spoken request says why it cannot be typed', async () => {
    const { projects, brainEvents, commands, settle } = bench({
      sessions: [session({ termProgram: 'iTerm.app' })],
    });
    const { attached } = attachedFrom(
      await projects.attach('/dev/shop', { sessionId: 'session-running' }),
    );
    expect(attached.canType).toBe(false);
    projects
      .current('/dev/shop')
      ?.brain.send({ ...TURN, turnId: 'voice-1', text: 'roda os testes' });
    await settle();
    expect(commands).toEqual([]);
    expect(brainEvents.at(-1)).toEqual({
      kind: 'failed',
      turnId: 'voice-1',
      reason: NOT_IN_VSCODE,
    });
  });

  it('its session ending lets it go, and choosing another replaces it', async () => {
    const { projects, events } = bench({ sessions: [session({})] });
    await projects.attach('/dev/shop', { sessionId: 'session-running' });
    await projects.attach('/dev/shop', { sessionId: null });
    expect(
      events.filter((event) => event.type === 'assistant.project_conversation_detached'),
    ).toEqual([
      {
        type: 'assistant.project_conversation_detached',
        payload: { folder: '/dev/shop', reason: 'replaced' },
      },
    ]);
    expect(projects.detach('/dev/shop', 'asked')).toBe(true);
    expect(projects.detach('/dev/shop', 'asked')).toBe(false);
  });
});

describe('reopening a conversation here', () => {
  it('is refused while its process is alive in a terminal outside VS Code, and nothing opens', async () => {
    const { projects, purposes, events } = bench({
      sessions: [session({ termProgram: 'iTerm.app', pid: 4242 })],
      alive: () => true,
    });
    await projects.attach('/dev/shop', { sessionId: null });
    const outcome = await projects.attach('/dev/shop', {
      sessionId: 'session-running',
      reopen: true,
    });
    expect(outcome).toEqual({ refused: 'open_elsewhere', message: STILL_OPEN_ELSEWHERE });
    expect(purposes).toHaveLength(1);
    expect(projects.current('/dev/shop')?.conversation.origin).toBe('opened');
    expect(events.some((event) => event.type === 'assistant.project_conversation_detached')).toBe(
      false,
    );
  });

  it('resumes it in a VS Code terminal once the process there is gone', async () => {
    const { projects, purposes, command } = bench({
      sessions: [session({ termProgram: 'iTerm.app', pid: 4242 })],
      alive: () => false,
    });
    const { attached } = attachedFrom(
      await projects.attach('/dev/shop', { sessionId: 'session-running', reopen: true }),
    );
    expect(purposes).toEqual([
      { kind: 'project_conversation', folder: '/dev/shop', sessionId: 'session-running' },
    ]);
    expect(attached).toMatchObject({
      origin: 'opened',
      sessionId: 'session-running',
      canType: true,
    });
    expect(command()).toContain("--resume 'session-running'");
  });

  it('one already running in VS Code is followed where it is, without a second process', async () => {
    const { projects, purposes } = bench({ sessions: [session({ pid: 4242 })], alive: () => true });
    const { attached } = attachedFrom(
      await projects.attach('/dev/shop', { sessionId: 'session-running', reopen: true }),
    );
    expect(purposes).toEqual([]);
    expect(attached).toMatchObject({ origin: 'running', canType: true });
  });

  it('the conversation this service opened, chosen again, stays the one terminal it has', async () => {
    const { projects, purposes, events } = bench();
    await projects.attach('/dev/shop', { sessionId: null });
    projects.hookTarget('token-1')?.sessionSeen?.('session-new');
    for (const reopen of [false, true]) {
      const { attached } = attachedFrom(
        await projects.attach('/dev/shop', { sessionId: 'session-new', reopen }),
      );
      expect(attached).toMatchObject({ origin: 'opened', sessionId: 'session-new' });
    }
    expect(purposes).toHaveLength(1);
    expect(events.some((event) => event.type === 'assistant.project_conversation_detached')).toBe(
      false,
    );
  });
});
