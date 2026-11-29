import type { AssistantCommand, DomainEvent, TerminalSession } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import type { CommandResult, EventCommandChannel } from './command-channel.ts';
import { createTypingHold } from './typing-hold.ts';

const SESSION = '20669cb7-e359-434c-9e9d-6bd4595d8db6';
const ROOT_TERMINAL = 'ed4d445c-e8fd-46a9-9c4e-508d5d98712e';
const ROOT_SESSION = '376bf5ec-0000-4000-8000-000000000000';
const DONE: CommandResult = { outcome: 'done', message: null };

function asking(id: string, since: string): TerminalSession {
  return {
    id,
    projectId: 'web-port',
    directory: '/repos/web-port',
    title: 'Eu tive que recarregar o VS Code',
    state: 'waiting',
    waiting: {
      kind: 'question',
      toolName: 'AskUserQuestion',
      text: 'Pode rodar a prova do VS Code agora?',
      options: ['Pode rodar, não vou digitar (Recomendado)', 'Espera'],
      since,
    },
    agents: [],
    startedAt: since,
    lastActivityAt: since,
  };
}

function working(id: string, at: string): TerminalSession {
  return { ...asking(id, at), state: 'working', waiting: null, lastActivityAt: at };
}

function inState(id: string, { state, at }: { state: TerminalSession['state']; at: string }) {
  return { ...working(id, at), state };
}

function ready(id: string, at: string): TerminalSession {
  return inState(id, { state: 'idle', at });
}

function bench() {
  const sessions: Record<string, TerminalSession> = {};
  const requested: AssistantCommand[] = [];
  const channel: EventCommandChannel = {
    run: (command) => {
      requested.push(command);
      return Promise.resolve(DONE);
    },
    claim: () => true,
    finish: () => true,
  };
  const transcriptsThatEnded = new Set<string>();
  const hold = createTypingHold({
    channel,
    sessions: () => sessions,
    turnEndedInTranscript: (session) => transcriptsThatEnded.has(session.id),
  });
  let nextId = 0;
  const event = (domain: DomainEvent) => {
    nextId += 1;
    hold.watch({ ...domain, id: nextId, at: '', stream: 'test' });
  };
  const see = (session: TerminalSession) => {
    sessions[session.id] = session;
    event({ type: 'terminal.session_seen', payload: { session } });
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  return { hold, sessions, requested, event, see, settle, transcriptsThatEnded };
}

describe('typing into a session only when it is ready for a new request', () => {
  it('waits while the question is open and the turn it answered goes on, and is typed when the session is idle', async () => {
    const { hold, requested, see, settle } = bench();
    see(asking(SESSION, '2026-11-29T21:08:56.474Z'));
    let result: CommandResult | null = null;
    void hold.commands
      .run({ kind: 'type_into_session', sessionId: SESSION, text: 'Obrigado.' })
      .then((settled) => {
        result = settled;
      });
    await settle();
    expect(requested).toEqual([]);
    expect(result).toBeNull();
    see(working(SESSION, '2026-11-29T21:09:13.661Z'));
    await settle();
    expect(requested).toEqual([]);
    see(ready(SESSION, '2026-11-29T21:09:43.208Z'));
    await settle();
    expect(requested).toEqual([
      { kind: 'type_into_session', sessionId: SESSION, text: 'Obrigado.' },
    ]);
    expect(result).toEqual(DONE);
  });

  it('a text said while the session works never reaches a question that opens before the turn ends', async () => {
    const { hold, requested, see, settle } = bench();
    see(working(SESSION, '2026-11-29T21:44:20.246Z'));
    void hold.commands.run({ kind: 'type_into_session', sessionId: SESSION, text: 'Boa.' });
    await settle();
    expect(requested).toEqual([]);
    see(asking(SESSION, '2026-11-29T21:44:31.785Z'));
    await settle();
    expect(requested).toEqual([]);
    see(working(SESSION, '2026-11-29T21:44:34.264Z'));
    await settle();
    expect(requested).toEqual([]);
    see(ready(SESSION, '2026-11-29T21:48:07.405Z'));
    await settle();
    expect(requested).toEqual([{ kind: 'type_into_session', sessionId: SESSION, text: 'Boa.' }]);
  });

  it('is typed at once into an idle session that asks nothing', async () => {
    const { hold, requested, see } = bench();
    see(ready(SESSION, '2026-11-29T21:48:07.405Z'));
    await hold.commands.run({ kind: 'type_into_session', sessionId: SESSION, text: 'Boa.' });
    expect(requested).toHaveLength(1);
  });

  it('a session whose last turn failed takes the text at once, like an idle one', async () => {
    const { hold, requested, see } = bench();
    see(inState(SESSION, { state: 'failed', at: '2026-11-29T21:48:07.405Z' }));
    await hold.commands.run({ kind: 'type_into_session', sessionId: SESSION, text: 'De novo.' });
    expect(requested).toHaveLength(1);
  });

  it('a session nobody has heard of since a restart, whose transcript does not show the turn ended, holds the text until it is seen idle', async () => {
    const { hold, requested, see, settle } = bench();
    see(inState(SESSION, { state: 'unknown', at: '2026-11-29T21:48:07.405Z' }));
    void hold.commands.run({ kind: 'type_into_session', sessionId: SESSION, text: 'Boa.' });
    await settle();
    expect(requested).toEqual([]);
    see(ready(SESSION, '2026-11-29T21:48:37.853Z'));
    await settle();
    expect(requested).toHaveLength(1);
  });

  it('a session nobody has heard of since a restart, whose transcript shows the turn ended, takes the text at once', async () => {
    const { hold, requested, see, transcriptsThatEnded } = bench();
    transcriptsThatEnded.add(SESSION);
    see(inState(SESSION, { state: 'unknown', at: '2026-11-29T21:48:07.405Z' }));
    await hold.commands.run({ kind: 'type_into_session', sessionId: SESSION, text: 'Boa.' });
    expect(requested).toHaveLength(1);
  });

  it('keeps the order of what waits, and a later text never goes first', async () => {
    const { hold, requested, see, settle } = bench();
    see(asking(SESSION, '2026-11-29T21:44:31.785Z'));
    void hold.commands.run({ kind: 'type_into_session', sessionId: SESSION, text: 'Boa.' });
    void hold.commands.run({ kind: 'type_into_session', sessionId: SESSION, text: 'Segue.' });
    see(ready(SESSION, '2026-11-29T21:48:07.405Z'));
    await settle();
    expect(requested.map((command) => ('text' in command ? command.text : null))).toEqual([
      'Boa.',
      'Segue.',
    ]);
  });

  it('a text that arrives as the session becomes idle waits behind the one already held', async () => {
    const { hold, sessions, requested, see, settle } = bench();
    see(asking(SESSION, '2026-11-29T21:44:31.785Z'));
    void hold.commands.run({ kind: 'type_into_session', sessionId: SESSION, text: 'Boa.' });
    sessions[SESSION] = ready(SESSION, '2026-11-29T21:48:07.405Z');
    void hold.commands.run({ kind: 'type_into_session', sessionId: SESSION, text: 'Segue.' });
    see(ready(SESSION, '2026-11-29T21:48:07.405Z'));
    await settle();
    expect(requested.map((command) => ('text' in command ? command.text : null))).toEqual([
      'Boa.',
      'Segue.',
    ]);
  });

  it('holds what goes into the terminal of a session that was handed over', async () => {
    const { hold, requested, event, see, settle } = bench();
    event({
      type: 'assistant.handed_over',
      payload: { terminalId: ROOT_TERMINAL, sessionId: ROOT_SESSION },
    });
    see(asking(ROOT_SESSION, '2026-11-29T21:48:30.000Z'));
    void hold.commands.run({
      kind: 'type_into_terminal',
      terminalId: ROOT_TERMINAL,
      text: '[Aviso do serviço] Aviso do serviço.',
    });
    await settle();
    expect(requested).toEqual([]);
    see(ready(ROOT_SESSION, '2026-11-29T21:48:40.000Z'));
    await settle();
    expect(requested).toHaveLength(1);
  });

  it('holds what goes into the terminal of an attached project conversation', async () => {
    const { hold, requested, event, see, settle } = bench();
    event({
      type: 'assistant.project_conversation_attached',
      payload: {
        folder: '/repos/web-port',
        sessionId: SESSION,
        terminalId: 'terminal-7',
        origin: 'opened',
        title: null,
        canType: true,
      },
    });
    see(working(SESSION, '2026-11-29T21:40:02.573Z'));
    void hold.commands.run({ kind: 'type_into_terminal', terminalId: 'terminal-7', text: '/exit' });
    await settle();
    expect(requested).toEqual([]);
  });

  it('a terminal whose session is not known yet is typed into at once', async () => {
    const { hold, requested } = bench();
    await hold.commands.run({ kind: 'type_into_terminal', terminalId: 'terminal-9', text: 'oi' });
    expect(requested).toHaveLength(1);
  });

  it('what types nothing is never held', async () => {
    const { hold, requested, see } = bench();
    see(working(SESSION, '2026-11-29T21:44:20.246Z'));
    await hold.commands.run({ kind: 'focus_terminal', sessionId: SESSION });
    await hold.commands.run({ kind: 'interrupt_session', sessionId: SESSION });
    expect(requested).toHaveLength(2);
  });

  it('a session that closed while it worked lets the text go, to fail in its terminal', async () => {
    const { hold, sessions, requested, event, see, settle } = bench();
    see(asking(SESSION, '2026-11-29T21:44:31.785Z'));
    void hold.commands.run({ kind: 'type_into_session', sessionId: SESSION, text: 'Boa.' });
    Reflect.deleteProperty(sessions, SESSION);
    event({ type: 'terminal.session_closed', payload: { terminalId: SESSION } });
    await settle();
    expect(requested).toHaveLength(1);
  });
});
