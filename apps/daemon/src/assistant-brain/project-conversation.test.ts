import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BrainEvent } from '@crowd-control/assistant-runtime';
import type {
  AssistantCommand,
  DomainEvent,
  EventEnvelope,
  ProjectConversation,
  ProjectSession,
  TerminalPurpose,
  TerminalSession,
} from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import type { CommandResult } from './command-channel.ts';
import { LAST_USED_SESSIONS_FILE } from './last-used-sessions.ts';
import {
  type AttachOutcome,
  createProjectConversations,
  NOT_IN_VSCODE,
  STILL_OPEN_ELSEWHERE,
} from './project-conversation.ts';
import { projectHistory, titleOfTranscript, transcriptsFolderOf } from './project-history.ts';
import { createTerminalBrain } from './terminal-brain.ts';
import { PROJECT_VOICE_RULE } from './terminal-prompts.ts';
import type { SessionGuidance } from './session-guidance.ts';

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
    now?: () => Date;
    dataDirectory?: string;
    transcripts?: string;
    sessionGuidance?: SessionGuidance;
  } = {},
) {
  const dataDirectory =
    options.dataDirectory ?? mkdtempSync(join(tmpdir(), 'project-conversation-'));
  const events: DomainEvent[] = [];
  const purposes: TerminalPurpose[] = [];
  const commands: AssistantCommand[] = [];
  const brainEvents: BrainEvent[] = [];
  const eventFolders: string[] = [];
  const shownFolders: { folder: string; conversation: ProjectConversation | null }[] = [];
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
  const watches: (() => void)[] = [];
  const { transcripts } = options;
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
    brainFor: ({ target, seen, turnIdPrefix }) =>
      createTerminalBrain({
        target,
        turnIdPrefix,
        commands: channel,
        gate: { startTurn: () => undefined, items: () => [] },
        utteranceFor: () => null,
        noticeFor: () => Promise.resolve(null),
        waitsForYou: () => false,
        seen,
        every: () => () => undefined,
      }),
    newToken: () => 'token-1',
    ...(options.sessionGuidance === undefined ? {} : { sessionGuidance: options.sessionGuidance }),
    folderShown: (folder, conversation) => shownFolders.push({ folder, conversation }),
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(transcripts === undefined
      ? {}
      : {
          transcriptOf: ({ sessionId }: { sessionId: string }) =>
            join(transcripts, `${sessionId}.jsonl`),
          every: (_delayMs: number, task: () => void) => {
            watches.push(task);
            return () => {
              watches.splice(watches.indexOf(task), 1);
            };
          },
        }),
  });
  projects.listen((event, folder) => {
    brainEvents.push(event);
    eventFolders.push(folder);
  });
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
    eventFolders,
    shownFolders,
    settle,
    command: () => lastCommand,
    watchTranscripts: () => {
      for (const task of [...watches]) task();
    },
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
      { kind: 'started', turnId: 'project-1-typed-1', text: 'e o deploy?', source: 'typed' },
    ]);
    projects.observed({
      hook_event_name: 'Stop',
      session_id: 'session-running',
      last_assistant_message: 'O deploy está verde.',
    });
    expect(brainEvents.at(-2)).toEqual({
      kind: 'piece',
      turnId: 'project-1-typed-1',
      text: 'O deploy está verde.',
    });
    expect(brainEvents.at(-1)).toEqual({
      kind: 'done',
      turnId: 'project-1-typed-1',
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
      { kind: 'started', turnId: 'project-1-typed-1', text: 'e o deploy?', source: 'typed' },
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

describe('the model and effort of an attached conversation', () => {
  const answeredBy = (model: string) =>
    `${JSON.stringify({
      type: 'assistant',
      isSidechain: false,
      message: { model, stop_reason: 'end_turn', content: [{ type: 'text', text: 'Pronto.' }] },
    })}\n`;
  const commandOutput = (text: string) =>
    `${JSON.stringify({
      type: 'user',
      isSidechain: false,
      message: { role: 'user', content: `<local-command-stdout>${text}</local-command-stdout>` },
    })}\n`;
  const optionsRecorded = (events: DomainEvent[]) =>
    events
      .filter((event) => event.type === 'assistant.project_conversation_attached')
      .map((event) => {
        const { model, effort } = event.payload as {
          model?: string | null;
          effort?: string | null;
        };
        return { model: model ?? null, effort: effort ?? null };
      });

  it('an answer whose line lands after the stop hook still shows its model', async () => {
    const transcripts = mkdtempSync(join(tmpdir(), 'project-transcripts-'));
    const transcript = join(transcripts, 'session-running.jsonl');
    writeFileSync(transcript, '');
    const { projects, events, settle, watchTranscripts } = bench({
      sessions: [session({})],
      transcripts,
    });
    attachedFrom(await projects.attach('/dev/shop', { sessionId: 'session-running' }));
    const turn = async ({
      answer,
      landsAfterTheStop,
    }: {
      answer: string;
      landsAfterTheStop: boolean;
    }) => {
      projects.observed({
        hook_event_name: 'UserPromptSubmit',
        session_id: 'session-running',
        prompt: 'me responde',
        transcript_path: transcript,
      });
      await settle();
      if (!landsAfterTheStop) appendFileSync(transcript, answer);
      projects.observed({
        hook_event_name: 'Stop',
        session_id: 'session-running',
        last_assistant_message: 'Pronto.',
        transcript_path: transcript,
      });
      if (landsAfterTheStop) appendFileSync(transcript, answer);
      watchTranscripts();
    };
    await turn({ answer: answeredBy('claude-opus-5-5'), landsAfterTheStop: false });
    expect(projects.current('/dev/shop')?.conversation.model).toBe('opus');
    await turn({ answer: answeredBy('claude-sonnet-5-5'), landsAfterTheStop: true });
    expect(projects.current('/dev/shop')?.conversation.model).toBe('sonnet');
    expect(optionsRecorded(events).at(-1)).toEqual({ model: 'sonnet', effort: null });
  });

  it('a /model or /effort run in its terminal shows with no turn of the assistant', async () => {
    const transcripts = mkdtempSync(join(tmpdir(), 'project-transcripts-'));
    const transcript = join(transcripts, 'session-running.jsonl');
    writeFileSync(transcript, answeredBy('claude-opus-5-5'));
    const { projects, events, watchTranscripts } = bench({
      sessions: [session({})],
      transcripts,
    });
    attachedFrom(await projects.attach('/dev/shop', { sessionId: 'session-running' }));
    appendFileSync(
      transcript,
      commandOutput('Set model to `Haiku 5.5` and saved as your default for new sessions'),
    );
    watchTranscripts();
    appendFileSync(transcript, commandOutput('Set effort level to low (saved): Quick'));
    watchTranscripts();
    watchTranscripts();
    expect(optionsRecorded(events)).toEqual([
      { model: null, effort: null },
      { model: 'opus', effort: null },
      { model: 'haiku', effort: null },
      { model: 'haiku', effort: 'low' },
    ]);
  });

  it('a conversation it opens is read once its session is known, and is no longer read once let go', async () => {
    const transcripts = mkdtempSync(join(tmpdir(), 'project-transcripts-'));
    writeFileSync(join(transcripts, 'session-new.jsonl'), answeredBy('claude-fable-5-2'));
    const { projects, watchTranscripts } = bench({ transcripts });
    attachedFrom(await projects.attach('/dev/shop', { sessionId: null }));
    watchTranscripts();
    expect(projects.current('/dev/shop')?.conversation.model).toBeUndefined();
    projects.hookTarget('token-1')?.sessionSeen?.('session-new');
    watchTranscripts();
    expect(projects.current('/dev/shop')?.conversation.model).toBe('fable');
    const held = projects.current('/dev/shop');
    projects.detach('/dev/shop', 'asked');
    appendFileSync(join(transcripts, 'session-new.jsonl'), answeredBy('claude-haiku-5-5'));
    watchTranscripts();
    expect(held?.conversation.model).toBe('fable');
  });
});

describe('the permission mode of an attached conversation', () => {
  const modesRecorded = (events: DomainEvent[]) =>
    events
      .filter((event) => event.type === 'assistant.project_conversation_attached')
      .map((event) => (event.payload as { permissionMode?: string | null }).permissionMode ?? null);

  it('any hook of a running conversation that names its mode shows on it at once, a tool batch and a notice included', async () => {
    const { projects, events } = bench({ sessions: [session({})] });
    attachedFrom(await projects.attach('/dev/shop', { sessionId: 'session-running' }));
    expect(projects.current('/dev/shop')?.conversation.permissionMode).toBeUndefined();
    projects.observed({
      hook_event_name: 'PostToolBatch',
      session_id: 'session-running',
      permission_mode: 'auto',
    });
    expect(projects.current('/dev/shop')?.conversation.permissionMode).toBe('auto');
    projects.observed({
      hook_event_name: 'Notification',
      session_id: 'session-running',
      permission_mode: 'default',
    });
    projects.observed({
      hook_event_name: 'Notification',
      session_id: 'session-running',
      permission_mode: 'default',
    });
    projects.observed({
      hook_event_name: 'PostToolBatch',
      session_id: 'session-running',
      agent_id: 'agent-1',
      permission_mode: 'plan',
    });
    projects.observed({
      hook_event_name: 'PostToolBatch',
      session_id: 'someone-else',
      permission_mode: 'bypassPermissions',
    });
    expect(projects.current('/dev/shop')?.conversation.permissionMode).toBe('default');
    expect(modesRecorded(events)).toEqual([null, 'auto', 'default']);
  });

  it('a mode switched in its terminal shows from its transcript, with no hook', async () => {
    const transcripts = mkdtempSync(join(tmpdir(), 'project-transcripts-'));
    const transcript = join(transcripts, 'session-running.jsonl');
    const modeLine = (permissionMode: string) =>
      `${JSON.stringify({ type: 'permission-mode', permissionMode, sessionId: 'session-running' })}\n`;
    writeFileSync(transcript, modeLine('auto'));
    const { projects, watchTranscripts } = bench({ sessions: [session({})], transcripts });
    attachedFrom(await projects.attach('/dev/shop', { sessionId: 'session-running' }));
    expect(projects.current('/dev/shop')?.conversation.permissionMode).toBe('auto');
    appendFileSync(transcript, modeLine('acceptEdits'));
    watchTranscripts();
    expect(projects.current('/dev/shop')?.conversation.permissionMode).toBe('acceptEdits');
  });

  it('a conversation it opens shows the mode its own hooks report', async () => {
    const { projects } = bench();
    await projects.attach('/dev/shop', { sessionId: null });
    projects.hookTarget('token-1')?.modeSeen?.('plan');
    expect(projects.current('/dev/shop')?.conversation.permissionMode).toBe('plan');
  });

  it('a new conversation starts with no mode, never the one of the conversation it replaces', async () => {
    const { projects } = bench({
      sessions: [session({}), session({ id: 'session-other', title: 'Outra' })],
    });
    attachedFrom(await projects.attach('/dev/shop', { sessionId: 'session-running' }));
    projects.observed({
      hook_event_name: 'PostToolBatch',
      session_id: 'session-running',
      permission_mode: 'auto',
    });
    attachedFrom(await projects.attach('/dev/shop', { sessionId: 'session-other' }));
    expect(projects.current('/dev/shop')?.conversation.permissionMode).toBeUndefined();
  });
});

describe('the title of an attached conversation', () => {
  it('follows the title its session gets in the terminal, and an untitled sighting keeps the one it has', async () => {
    const { projects, events } = bench({ sessions: [session({})] });
    attachedFrom(await projects.attach('/dev/shop', { sessionId: 'session-running' }));
    const seen = (title: string | null) => {
      projects.watch(
        envelope({ type: 'terminal.session_seen', payload: { session: session({ title }) } }),
      );
    };
    seen('Corrige o frete e o cupom');
    expect(projects.current('/dev/shop')?.conversation.title).toBe('Corrige o frete e o cupom');
    expect(events.at(-1)).toMatchObject({
      type: 'assistant.project_conversation_attached',
      payload: { title: 'Corrige o frete e o cupom' },
    });
    const recorded = events.length;
    seen(null);
    seen('Corrige o frete e o cupom');
    expect(projects.current('/dev/shop')?.conversation.title).toBe('Corrige o frete e o cupom');
    expect(events).toHaveLength(recorded);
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

describe('following the live conversation of the folder', () => {
  const FOLDER = '/dev/shop';
  const attachedEvents = (events: DomainEvent[]) =>
    events.filter((event) => event.type === 'assistant.project_conversation_attached');
  const detachedEvents = (events: DomainEvent[]) =>
    events.filter((event) => event.type === 'assistant.project_conversation_detached');
  const clockAt = (iso: string) => {
    const clock = { at: iso };
    return { clock, now: () => new Date(clock.at) };
  };

  it('attaches the running VS Code session of the folder with the newest activity, never one elsewhere, dead or from the history', () => {
    const sessions = [
      session({ id: 'vscode-older', lastActivityAt: '2026-11-29T10:01:00.000Z' }),
      session({ id: 'vscode-newest', lastActivityAt: '2026-11-29T10:03:00.000Z' }),
      session({
        id: 'iterm-newer',
        termProgram: 'iTerm.app',
        lastActivityAt: '2026-11-29T10:09:00.000Z',
      }),
      session({ id: 'vscode-dead', pid: 999, lastActivityAt: '2026-11-29T10:08:00.000Z' }),
      session({
        id: 'other-folder',
        directory: '/dev/blog',
        lastActivityAt: '2026-11-29T10:07:00.000Z',
      }),
    ];
    const { projects } = bench({
      sessions,
      alive: (pid) => pid !== 999,
      history: [
        {
          sessionId: 'old',
          title: 'x',
          lastActivityAt: '2026-11-29T11:00:00.000Z',
          place: 'history',
        },
      ],
    });
    projects.follow(FOLDER);
    expect(projects.current(FOLDER)?.conversation).toMatchObject({
      sessionId: 'vscode-newest',
      origin: 'running',
      canType: true,
    });
  });

  it('with no running VS Code session in the folder, nothing is attached', () => {
    const { projects, events } = bench({
      sessions: [session({ termProgram: 'iTerm.app' })],
      history: [{ sessionId: 'old', title: 'x', lastActivityAt: '', place: 'history' }],
    });
    projects.follow(FOLDER);
    expect(projects.current(FOLDER)).toBeNull();
    expect(events).toEqual([]);
  });

  it('a conversation started in the folder after the attached one was last used becomes the attached one', () => {
    const sessions = [session({ id: 'first', lastActivityAt: '2026-11-29T10:01:00.000Z' })];
    const { clock, now } = clockAt('2026-11-29T10:01:00.000Z');
    const { projects, events } = bench({ sessions, now });
    projects.follow(FOLDER);
    clock.at = '2026-11-29T10:03:00.000Z';
    sessions.push(
      session({
        id: 'second',
        startedAt: '2026-11-29T10:02:00.000Z',
        lastActivityAt: '2026-11-29T10:02:00.000Z',
      }),
    );
    projects.follow(FOLDER);
    expect(projects.current(FOLDER)?.conversation.sessionId).toBe('second');
    expect(detachedEvents(events)).toEqual([
      {
        type: 'assistant.project_conversation_detached',
        payload: { folder: FOLDER, reason: 'replaced' },
      },
    ]);
  });

  it('following the session already attached records nothing, however often it looks', () => {
    const { projects, events } = bench({ sessions: [session({})] });
    projects.follow(FOLDER);
    projects.follow(FOLDER);
    projects.follow(FOLDER);
    expect(attachedEvents(events)).toHaveLength(1);
    expect(detachedEvents(events)).toEqual([]);
  });

  it('choosing the session already attached records nothing and keeps it', async () => {
    const { projects, events } = bench({ sessions: [session({})] });
    await projects.attach(FOLDER, { sessionId: 'session-running' });
    const before = projects.current(FOLDER)?.brain;
    for (let click = 0; click < 3; click += 1) {
      await projects.attach(FOLDER, { sessionId: 'session-running' });
    }
    expect(attachedEvents(events)).toHaveLength(1);
    expect(detachedEvents(events)).toEqual([]);
    expect(projects.current(FOLDER)?.brain).toBe(before);
  });

  it('when the attached session ends, the next running one is attached, and with none left it stays detached', () => {
    const sessions = [
      session({ id: 'newest', lastActivityAt: '2026-11-29T10:03:00.000Z' }),
      session({ id: 'next', lastActivityAt: '2026-11-29T10:02:00.000Z' }),
    ];
    const { projects, events } = bench({ sessions });
    projects.follow(FOLDER);
    projects.observed({ hook_event_name: 'SessionEnd', session_id: 'newest' });
    expect(projects.current(FOLDER)?.conversation.sessionId).toBe('next');
    sessions.splice(0, sessions.length);
    projects.watch(envelope({ type: 'terminal.session_closed', payload: { terminalId: 'next' } }));
    expect(projects.current(FOLDER)).toBeNull();
    expect(detachedEvents(events).map((event) => event.payload)).toEqual([
      { folder: FOLDER, reason: 'session_ended' },
      { folder: FOLDER, reason: 'session_ended' },
    ]);
  });

  it('a session that ended is not attached again while it shows no newer activity', () => {
    const sessions = [session({ id: 'ended', lastActivityAt: '2026-11-29T10:03:00.000Z' })];
    const { clock, now } = clockAt('2026-11-29T10:04:00.000Z');
    const { projects } = bench({ sessions, now });
    projects.follow(FOLDER);
    projects.observed({ hook_event_name: 'SessionEnd', session_id: 'ended' });
    projects.follow(FOLDER);
    expect(projects.current(FOLDER)).toBeNull();
    clock.at = '2026-11-29T10:06:00.000Z';
    sessions[0] = session({ id: 'ended', lastActivityAt: '2026-11-29T10:05:00.000Z' });
    projects.follow(FOLDER);
    expect(projects.current(FOLDER)?.conversation.sessionId).toBe('ended');
  });

  it("a person's choice holds against newer activity elsewhere, and gives way to a session started after the choice", async () => {
    const sessions = [
      session({ id: 'newest', lastActivityAt: '2026-11-29T10:03:00.000Z' }),
      session({ id: 'chosen', lastActivityAt: '2026-11-29T10:01:00.000Z' }),
    ];
    const { clock, now } = clockAt('2026-11-29T10:05:00.000Z');
    const { projects } = bench({ sessions, now });
    await projects.attach(FOLDER, { sessionId: 'chosen' });
    projects.follow(FOLDER);
    expect(projects.current(FOLDER)?.conversation.sessionId).toBe('chosen');
    sessions[0] = session({ id: 'newest', lastActivityAt: '2026-11-29T10:07:00.000Z' });
    projects.follow(FOLDER);
    expect(projects.current(FOLDER)?.conversation.sessionId).toBe('chosen');
    clock.at = '2026-11-29T10:09:00.000Z';
    sessions.push(
      session({
        id: 'started-later',
        startedAt: '2026-11-29T10:08:00.000Z',
        lastActivityAt: '2026-11-29T10:08:00.000Z',
      }),
    );
    projects.follow(FOLDER);
    expect(projects.current(FOLDER)?.conversation.sessionId).toBe('started-later');
  });

  it("choosing the assistant's own conversation keeps the folder detached through new activity, until a session starts after the choice", () => {
    const sessions = [session({ lastActivityAt: '2026-11-29T10:03:00.000Z' })];
    const { now } = clockAt('2026-11-29T10:05:00.000Z');
    const { projects } = bench({ sessions, now });
    projects.follow(FOLDER);
    projects.detach(FOLDER, 'asked');
    projects.follow(FOLDER);
    expect(projects.current(FOLDER)).toBeNull();
    sessions[0] = session({ lastActivityAt: '2026-11-29T10:06:00.000Z' });
    projects.follow(FOLDER);
    expect(projects.current(FOLDER)).toBeNull();
    sessions.push(
      session({
        id: 'started-later',
        startedAt: '2026-11-29T10:07:00.000Z',
        lastActivityAt: '2026-11-29T10:07:00.000Z',
      }),
    );
    projects.follow(FOLDER);
    expect(projects.current(FOLDER)?.conversation.sessionId).toBe('started-later');
  });

  it('a conversation the service opened is not replaced while it waits to learn its session', async () => {
    const sessions: TerminalSession[] = [];
    const { now } = clockAt('2026-11-29T10:00:00.000Z');
    const { projects } = bench({ sessions, now });
    await projects.attach(FOLDER, { sessionId: null });
    sessions.push(session({ id: 'its-own', lastActivityAt: '2026-11-29T10:01:00.000Z' }));
    projects.follow(FOLDER);
    expect(projects.current(FOLDER)?.conversation).toMatchObject({
      origin: 'opened',
      sessionId: null,
    });
    projects.hookTarget('token-1')?.sessionSeen?.('its-own');
    projects.follow(FOLDER);
    expect(projects.current(FOLDER)?.conversation).toMatchObject({
      origin: 'opened',
      sessionId: 'its-own',
    });
  });
});

describe('following the session of the focused terminal', () => {
  const FOLDER = '/dev/garage';
  const attachedIds = (events: DomainEvent[]) =>
    events.flatMap((event) =>
      event.type === 'assistant.project_conversation_attached' ? [event.payload.sessionId] : [],
    );
  const inGarage = (overrides: Partial<TerminalSession>) =>
    session({ directory: FOLDER, ...overrides });

  it('attaches that session by its id, not the one of the folder with the newest activity, and brings its folder to the front', () => {
    const sessions = [
      inGarage({ id: 'newest', lastActivityAt: '2026-11-29T10:09:00.000Z' }),
      inGarage({ id: 'focused', lastActivityAt: '2026-11-29T10:01:00.000Z' }),
    ];
    const { projects, events, shownFolders } = bench({ sessions });
    projects.followSession({ folder: FOLDER, sessionId: 'focused' });
    expect(projects.current(FOLDER)?.conversation).toMatchObject({
      sessionId: 'focused',
      origin: 'running',
      canType: true,
    });
    expect(attachedIds(events)).toEqual(['focused']);
    expect(shownFolders.map((shown) => shown.conversation?.sessionId)).toEqual(['focused']);
  });

  it('keeps it against newer activity in the folder, and focusing it again records nothing', () => {
    const sessions = [
      inGarage({ id: 'newest', lastActivityAt: '2026-11-29T10:09:00.000Z' }),
      inGarage({ id: 'focused', lastActivityAt: '2026-11-29T10:01:00.000Z' }),
    ];
    const { projects, events } = bench({ sessions });
    projects.followSession({ folder: FOLDER, sessionId: 'focused' });
    projects.followSession({ folder: FOLDER, sessionId: 'focused' });
    sessions[0] = inGarage({ id: 'newest', lastActivityAt: '2026-11-29T10:12:00.000Z' });
    projects.follow(FOLDER);
    expect(projects.current(FOLDER)?.conversation.sessionId).toBe('focused');
    expect(attachedIds(events)).toEqual(['focused']);
  });

  it('focusing another session of the folder replaces the attached one', () => {
    const sessions = [inGarage({ id: 'first' }), inGarage({ id: 'second' })];
    const { projects, events } = bench({ sessions });
    projects.followSession({ folder: FOLDER, sessionId: 'first' });
    projects.followSession({ folder: FOLDER, sessionId: 'second' });
    expect(projects.current(FOLDER)?.conversation.sessionId).toBe('second');
    expect(attachedIds(events)).toEqual(['first', 'second']);
  });

  it('a session that no longer runs, or runs outside VS Code, is never opened again: the folder follows as before', async () => {
    const sessions = [
      inGarage({ id: 'dead', pid: 999 }),
      inGarage({ id: 'iterm', termProgram: 'iTerm.app' }),
      inGarage({ id: 'alive', lastActivityAt: '2026-11-29T10:01:00.000Z' }),
    ];
    const { projects, purposes, settle } = bench({ sessions, alive: (pid) => pid !== 999 });
    projects.followSession({ folder: FOLDER, sessionId: 'dead' });
    projects.followSession({ folder: FOLDER, sessionId: 'iterm' });
    await settle();
    expect(purposes).toEqual([]);
    expect(projects.current(FOLDER)?.conversation.sessionId).toBe('alive');
  });

  it('a conversation the service opened is not replaced while it waits to learn its session', async () => {
    const sessions: TerminalSession[] = [];
    const { projects } = bench({ sessions });
    await projects.attach(FOLDER, { sessionId: null });
    sessions.push(inGarage({ id: 'other' }));
    projects.followSession({ folder: FOLDER, sessionId: 'other' });
    expect(projects.current(FOLDER)?.conversation).toMatchObject({
      origin: 'opened',
      sessionId: null,
    });
  });
});

describe('the session last used in a folder', () => {
  const FOLDER = '/dev/shop';
  const clockAt = (iso: string) => {
    const clock = { at: iso };
    return { clock, now: () => new Date(clock.at) };
  };
  const mainThread = (overrides: Partial<TerminalSession> = {}) =>
    session({
      id: 'main-thread',
      pid: 101,
      startedAt: '2026-11-29T09:00:00.000Z',
      lastActivityAt: '2026-11-29T10:01:00.000Z',
      ...overrides,
    });
  const sideSession = (overrides: Partial<TerminalSession> = {}) =>
    session({
      id: 'side-session',
      pid: 202,
      startedAt: '2026-11-29T09:30:00.000Z',
      lastActivityAt: '2026-11-29T10:00:00.000Z',
      ...overrides,
    });
  const savedIn = (dataDirectory: string) =>
    JSON.parse(readFileSync(join(dataDirectory, LAST_USED_SESSIONS_FILE), 'utf8')) as unknown;

  it('is reattached when the service starts again, even when a side session in the folder shows newer activity', async () => {
    const sessions = [mainThread(), sideSession()];
    const { now } = clockAt('2026-11-29T10:05:00.000Z');
    const before = bench({ sessions, now });
    await before.projects.attach(FOLDER, { sessionId: 'main-thread' });
    sessions[1] = sideSession({ lastActivityAt: '2026-11-29T10:30:00.000Z' });
    const after = bench({ sessions, now, dataDirectory: before.dataDirectory });
    after.projects.follow(FOLDER);
    expect(after.projects.current(FOLDER)?.conversation.sessionId).toBe('main-thread');
  });

  it('when it is gone, the running session with the newest activity is attached and becomes the one remembered', async () => {
    const sessions = [mainThread(), sideSession()];
    const { now } = clockAt('2026-11-29T10:05:00.000Z');
    const before = bench({ sessions, now });
    await before.projects.attach(FOLDER, { sessionId: 'main-thread' });
    const after = bench({
      sessions,
      now,
      alive: (pid) => pid !== 101,
      dataDirectory: before.dataDirectory,
    });
    after.projects.follow(FOLDER);
    expect(after.projects.current(FOLDER)?.conversation.sessionId).toBe('side-session');
    expect(savedIn(before.dataDirectory)).toEqual({
      version: 1,
      folders: [{ folder: FOLDER, sessionId: 'side-session', usedAt: '2026-11-29T10:05:00.000Z' }],
    });
  });

  it("a person's choice becomes the session remembered for the folder, in a file only the owner reads", async () => {
    const sessions = [mainThread(), sideSession({ lastActivityAt: '2026-11-29T10:04:00.000Z' })];
    const { now } = clockAt('2026-11-29T10:05:00.000Z');
    const { projects, dataDirectory } = bench({ sessions, now });
    projects.follow(FOLDER);
    expect(projects.current(FOLDER)?.conversation.sessionId).toBe('side-session');
    await projects.attach(FOLDER, { sessionId: 'main-thread' });
    expect(savedIn(dataDirectory)).toEqual({
      version: 1,
      folders: [{ folder: FOLDER, sessionId: 'main-thread', usedAt: '2026-11-29T10:05:00.000Z' }],
    });
    expect(statSync(join(dataDirectory, LAST_USED_SESSIONS_FILE)).mode & 0o777).toBe(0o600);
  });

  it('a conversation the service opened is remembered once its session is known', async () => {
    const { now } = clockAt('2026-11-29T10:05:00.000Z');
    const { projects, dataDirectory } = bench({ now });
    await projects.attach(FOLDER, { sessionId: null });
    projects.hookTarget('token-1')?.sessionSeen?.('its-own');
    expect(savedIn(dataDirectory)).toEqual({
      version: 1,
      folders: [{ folder: FOLDER, sessionId: 'its-own', usedAt: '2026-11-29T10:05:00.000Z' }],
    });
  });

  it('activity in a side session never takes the voice from the session remembered', () => {
    const sessions = [mainThread(), sideSession()];
    const { clock, now } = clockAt('2026-11-29T10:05:00.000Z');
    const { projects, events } = bench({ sessions, now });
    projects.follow(FOLDER);
    for (const minute of ['10', '20', '30']) {
      clock.at = `2026-11-29T10:${minute}:30.000Z`;
      sessions[1] = sideSession({ lastActivityAt: `2026-11-29T10:${minute}:00.000Z` });
      projects.follow(FOLDER);
    }
    expect(projects.current(FOLDER)?.conversation.sessionId).toBe('main-thread');
    expect(
      events.filter((event) => event.type === 'assistant.project_conversation_detached'),
    ).toEqual([]);
  });

  it('speaking to the attached conversation marks it as used, so a session started before that does not take the voice', async () => {
    const sessions = [mainThread()];
    const { clock, now } = clockAt('2026-11-29T10:05:00.000Z');
    const { projects, settle } = bench({ sessions, now });
    projects.follow(FOLDER);
    clock.at = '2026-11-29T10:10:00.000Z';
    projects.current(FOLDER)?.brain.send({ ...TURN, turnId: 'voice-1', text: 'e os testes?' });
    await settle();
    sessions.push(
      sideSession({
        startedAt: '2026-11-29T10:08:00.000Z',
        lastActivityAt: '2026-11-29T10:09:00.000Z',
      }),
    );
    projects.follow(FOLDER);
    expect(projects.current(FOLDER)?.conversation.sessionId).toBe('main-thread');
  });

  it('a file that cannot be read counts as nothing remembered, and the newest session is attached', () => {
    const dataDirectory = mkdtempSync(join(tmpdir(), 'project-conversation-'));
    writeFileSync(join(dataDirectory, LAST_USED_SESSIONS_FILE), '{"version":1,"folders":[{"fold');
    const sessions = [mainThread(), sideSession({ lastActivityAt: '2026-11-29T10:04:00.000Z' })];
    const { projects } = bench({ sessions, dataDirectory });
    projects.follow(FOLDER);
    expect(projects.current(FOLDER)?.conversation.sessionId).toBe('side-session');
  });
});

describe('a running conversation with a scheduled task', () => {
  it('the prompt the task fires is not captioned as the person, and its answer is not spoken', async () => {
    const { projects, brainEvents, settle } = bench({ sessions: [session({})] });
    await projects.attach('/dev/shop', { sessionId: 'session-running' });
    projects.observed({
      hook_event_name: 'Stop',
      session_id: 'session-running',
      session_crons: [
        {
          id: 'c1',
          schedule: '*/3 * * * *',
          recurring: true,
          prompt: '/workflow-loop resume skills',
        },
      ],
    });
    projects.observed({
      hook_event_name: 'UserPromptSubmit',
      session_id: 'session-running',
      prompt: '/workflow-loop resume skills',
    });
    await settle();
    projects.observed({
      hook_event_name: 'Stop',
      session_id: 'session-running',
      last_assistant_message: 'Os itens 2 e 9 seguem em curso.',
    });
    await settle();
    expect(brainEvents).toEqual([]);
  });
});

describe('several VS Code windows, one in front', () => {
  const SHOP = '/dev/shop';
  const BLOG = '/dev/blog';
  const twoWindows = () =>
    bench({
      sessions: [
        session({ id: 'shop-session', directory: SHOP }),
        session({ id: 'blog-session', directory: BLOG, title: 'Novo post' }),
      ],
    });
  const typedInto = (
    projects: ReturnType<typeof bench>['projects'],
    { sessionId, prompt }: { sessionId: string; prompt: string },
  ) => {
    projects.observed({ hook_event_name: 'UserPromptSubmit', session_id: sessionId, prompt });
  };
  const stopped = (
    projects: ReturnType<typeof bench>['projects'],
    { sessionId, answer }: { sessionId: string; answer: string },
  ) => {
    projects.observed({
      hook_event_name: 'Stop',
      session_id: sessionId,
      last_assistant_message: answer,
    });
  };

  it('a prompt typed into the conversation of a window behind reaches the face of its own folder only', async () => {
    const { projects, brainEvents, eventFolders, settle } = twoWindows();
    projects.follow(SHOP);
    projects.follow(BLOG);
    typedInto(projects, { sessionId: 'shop-session', prompt: 'claude' });
    await settle();
    stopped(projects, { sessionId: 'shop-session', answer: 'Oi.' });
    await settle();
    expect(brainEvents).toEqual([
      { kind: 'started', turnId: 'project-1-typed-1', text: 'claude', source: 'typed' },
      { kind: 'piece', turnId: 'project-1-typed-1', text: 'Oi.' },
      { kind: 'done', turnId: 'project-1-typed-1', waitsForYou: false },
    ]);
    expect(new Set(eventFolders)).toEqual(new Set([SHOP]));
  });

  it('the answer to a spoken request goes to the face of its folder when the person moved to another window', async () => {
    const { projects, brainEvents, eventFolders, settle } = twoWindows();
    projects.follow(SHOP);
    projects.current(SHOP)?.brain.send({ ...TURN, turnId: 'voice-1', text: 'roda os testes' });
    await settle();
    typedInto(projects, { sessionId: 'shop-session', prompt: 'roda os testes' });
    await settle();
    projects.follow(BLOG);
    stopped(projects, { sessionId: 'shop-session', answer: 'Passaram.' });
    expect(brainEvents).toEqual([
      { kind: 'started', turnId: 'voice-1', text: 'roda os testes', source: 'voice' },
      { kind: 'piece', turnId: 'voice-1', text: 'Passaram.' },
      { kind: 'done', turnId: 'voice-1', waitsForYou: false },
    ]);
    expect(new Set(eventFolders)).toEqual(new Set([SHOP]));
  });

  it('coming back to a window does not repeat the turn its face already follows', async () => {
    const { projects, brainEvents, settle } = twoWindows();
    projects.follow(SHOP);
    projects.follow(BLOG);
    typedInto(projects, { sessionId: 'shop-session', prompt: 'e o deploy?' });
    await settle();
    projects.follow(SHOP);
    stopped(projects, { sessionId: 'shop-session', answer: 'Está no ar.' });
    expect(brainEvents).toEqual([
      { kind: 'started', turnId: 'project-1-typed-1', text: 'e o deploy?', source: 'typed' },
      { kind: 'piece', turnId: 'project-1-typed-1', text: 'Está no ar.' },
      { kind: 'done', turnId: 'project-1-typed-1', waitsForYou: false },
    ]);
  });

  it('the turns of two windows never share an id', async () => {
    const { projects, brainEvents, eventFolders, settle } = twoWindows();
    projects.follow(SHOP);
    projects.follow(BLOG);
    typedInto(projects, { sessionId: 'blog-session', prompt: 'publica o post' });
    typedInto(projects, { sessionId: 'shop-session', prompt: 'e o deploy?' });
    await settle();
    expect(brainEvents.map((event) => event.turnId)).toEqual([
      'project-2-typed-1',
      'project-1-typed-1',
    ]);
    expect(eventFolders).toEqual([BLOG, SHOP]);
  });

  it('a turn of a followed session that ends in an API failure closes, though no stop hook comes', async () => {
    const { projects, brainEvents, settle } = twoWindows();
    const transcript = join(mkdtempSync(join(tmpdir(), 'project-failure-')), 'shop.jsonl');
    writeFileSync(transcript, '');
    projects.follow(SHOP);
    projects.observed({
      hook_event_name: 'UserPromptSubmit',
      session_id: 'shop-session',
      prompt: 'e o deploy?',
      transcript_path: transcript,
    });
    await settle();
    appendFileSync(
      transcript,
      `${JSON.stringify({ type: 'assistant', isSidechain: false, message: { model: '<synthetic>', stop_reason: 'stop_sequence', content: [] } })}\n`,
    );
    projects.observed({
      hook_event_name: 'StopFailure',
      session_id: 'shop-session',
      transcript_path: transcript,
    });
    expect(brainEvents.at(-1)).toMatchObject({ kind: 'failed', turnId: 'project-1-typed-1' });
    expect(projects.current(SHOP)?.brain.busy()).toBe(false);
  });

  it('stopping a turn reaches the conversation that runs it, even with another window in front', async () => {
    const { projects, commands, settle } = twoWindows();
    projects.follow(SHOP);
    projects.current(SHOP)?.brain.send({ ...TURN, turnId: 'voice-1', text: 'roda os testes' });
    await settle();
    typedInto(projects, { sessionId: 'shop-session', prompt: 'roda os testes' });
    await settle();
    projects.follow(BLOG);
    projects.interrupt('voice-1');
    await settle();
    expect(commands.at(-1)).toEqual({ kind: 'interrupt_session', sessionId: 'shop-session' });
  });

  it('bringing a window to the front tells its folder and the conversation it follows, once per change', () => {
    const { projects, shownFolders } = bench({
      sessions: [session({ id: 'shop-session', directory: SHOP })],
    });
    projects.follow(SHOP);
    projects.follow(SHOP);
    projects.follow(BLOG);
    projects.follow(SHOP);
    expect(
      shownFolders.map(({ folder, conversation }) => [folder, conversation?.sessionId ?? null]),
    ).toEqual([
      [SHOP, 'shop-session'],
      [BLOG, null],
      [SHOP, 'shop-session'],
    ]);
  });

  it('a window placed behind follows the live conversation of its folder and shows it, leaving the front where it was', () => {
    const { projects, shownFolders } = bench({
      sessions: [
        session({ id: 'shop-session', directory: SHOP }),
        session({ id: 'blog-session', directory: BLOG }),
      ],
    });
    projects.follow(BLOG);
    projects.followBehind(SHOP);
    projects.follow(BLOG);
    expect(projects.current(SHOP)?.conversation).toMatchObject({
      sessionId: 'shop-session',
      origin: 'running',
    });
    expect(
      shownFolders.map(({ folder, conversation }) => [folder, conversation?.sessionId ?? null]),
    ).toEqual([
      [BLOG, 'blog-session'],
      [SHOP, 'shop-session'],
    ]);
  });
});

describe('the start guidance of a session the face follows but the service did not open', () => {
  function followed() {
    const voice = { language: 'Brazilian Portuguese' };
    const sessionGuidance: SessionGuidance = {
      atStart: (folder) => `Read aloud in ${folder ?? 'nowhere'}, in ${voice.language}.`,
      languageOf: () => voice.language,
      languageChanged: (language) => `Now talk in ${language}.`,
    };
    const { projects } = bench({
      sessions: [session({ id: 'session-running', directory: '/dev/shop' })],
      sessionGuidance,
    });
    projects.follow('/dev/shop');
    const answer = (hook: object, termProgram: string | null = 'vscode') =>
      projects.answerObserved(hook, { termProgram });
    return { answer, voice };
  }
  const startOf = (sessionId: string, cwd: string) => ({
    hook_event_name: 'SessionStart',
    source: 'startup',
    session_id: sessionId,
    cwd,
  });

  it('the attached session and a new session in a VS Code terminal of a followed folder get it at their start', () => {
    const { answer } = followed();
    expect(answer(startOf('session-running', '/dev/shop'))).toEqual({
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext: 'Read aloud in /dev/shop, in Brazilian Portuguese.',
      },
    });
    expect(answer(startOf('session-new', '/dev/shop'))).toMatchObject({
      hookSpecificOutput: { hookEventName: 'SessionStart' },
    });
  });

  it('a session in a folder no face follows, outside VS Code, or inside a subagent gets nothing', () => {
    const { answer } = followed();
    expect(answer(startOf('session-blog', '/dev/blog'))).toBeNull();
    expect(answer(startOf('session-iterm', '/dev/shop'), 'iTerm.app')).toBeNull();
    expect(answer({ ...startOf('session-running', '/dev/shop'), agent_id: 'agent-1' })).toBeNull();
  });

  it('a prompt gets the new language once after the voice changed language, and nothing otherwise', () => {
    const { answer, voice } = followed();
    const prompt = {
      hook_event_name: 'UserPromptSubmit',
      session_id: 'session-running',
      prompt: 'oi',
    };
    answer(startOf('session-running', '/dev/shop'));
    expect(answer(prompt)).toBeNull();
    voice.language = 'English';
    expect(answer(prompt)).toEqual({
      hookSpecificOutput: {
        hookEventName: 'UserPromptSubmit',
        additionalContext: 'Now talk in English.',
      },
    });
    expect(answer(prompt)).toBeNull();
    expect(answer({ ...prompt, session_id: 'session-blog', cwd: '/dev/blog' })).toBeNull();
  });
});

describe('a conversation the service opened, seen by the observation hooks too', () => {
  it('gets its start guidance only from its own hooks, never a second time from the observation hooks', async () => {
    const sessionGuidance: SessionGuidance = {
      atStart: () => 'Read aloud.',
      languageOf: () => 'English',
      languageChanged: (language) => `Now talk in ${language}.`,
    };
    const { projects } = bench({ sessionGuidance });
    attachedFrom(await projects.attach('/dev/shop', { sessionId: null }));
    projects.follow('/dev/shop');
    const start = {
      hook_event_name: 'SessionStart',
      source: 'startup',
      session_id: 'fake-1',
      cwd: '/dev/shop',
    };
    expect(projects.answerObserved(start, { termProgram: 'vscode' })).toBeNull();
    projects.hookTarget('token-1')?.sessionSeen?.('fake-1');
    expect(projects.answerObserved(start, { termProgram: 'vscode' })).toBeNull();
    expect(
      projects.answerObserved({ ...start, session_id: 'another' }, { termProgram: 'vscode' }),
    ).toMatchObject({ hookSpecificOutput: { hookEventName: 'SessionStart' } });
  });
});
