import type { DomainEvent, EventEnvelope, TerminalServerMessage } from '@crowd-control/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PtyProcess, PtyRequest } from './pty.ts';
import {
  createTerminals,
  MAX_TERMINALS,
  shellArguments,
  type TerminalCommand,
  terminalEnvironment,
  terminalShell,
  TICKET_LIFE_MS,
} from './terminals.ts';

const SIZE = { columns: 80, rows: 24 };
const PURPOSE = { kind: 'account_login', accountId: 'a1' } as const;

interface FakePty {
  request: PtyRequest;
  written: string[];
  sizes: [number, number][];
  killed: number;
  say: (data: string) => void;
  exit: (code: number) => void;
}

function bench(command: Partial<TerminalCommand> = {}) {
  const started: FakePty[] = [];
  const events: EventEnvelope[] = [];
  const record = (event: DomainEvent) => {
    events.push({
      ...event,
      id: events.length + 1,
      at: new Date(Date.UTC(2026, 10, 25, 12, 0, events.length)).toISOString(),
      stream: 'terminals',
    });
  };
  let nextId = 0;
  const terminals = createTerminals({
    commandFor: () =>
      Promise.resolve({
        shown: 'claude',
        run: 'claude',
        directory: '/home/dev',
        environment: {},
        ...command,
      }),
    spawn(request): PtyProcess {
      const output: ((data: string) => void)[] = [];
      const exits: ((code: number) => void)[] = [];
      const fake: FakePty = {
        request,
        written: [],
        sizes: [],
        killed: 0,
        say: (data) => {
          for (const listener of output) listener(data);
        },
        exit: (code) => {
          for (const listener of exits) listener(code);
        },
      };
      started.push(fake);
      return {
        onOutput: (listener) => output.push(listener),
        onExit: (listener) => exits.push(listener),
        write: (data) => fake.written.push(data),
        resize: (columns, rows) => fake.sizes.push([columns, rows]),
        kill: () => {
          fake.killed += 1;
        },
      };
    },
    shell: '/bin/sh',
    parentEnvironment: { PATH: '/usr/bin' },
    newId: () => `t${String(++nextId)}`,
    record,
    recorded: () => events,
  });
  const sent: TerminalServerMessage[] = [];
  const attach = (terminalId: string) =>
    terminals.attach(terminalId, SIZE, (message) => sent.push(message));
  return { terminals, started, events, sent, attach };
}

describe('opening a terminal', () => {
  it('nothing runs until the screen attaches', async () => {
    const { terminals, started, events, attach } = bench();
    const opened = await terminals.open(PURPOSE);
    expect(opened).toEqual({ terminalId: 't1', command: 'claude', directory: '/home/dev' });
    expect(started).toEqual([]);
    expect(events).toEqual([]);
    attach('t1');
    expect(started).toHaveLength(1);
  });

  it('every opening leaves an audit entry with who it is for and the command', async () => {
    const { terminals, events, attach } = bench();
    await terminals.open(PURPOSE);
    attach('t1');
    expect(events).toMatchObject([
      {
        type: 'terminal.opened',
        payload: { terminalId: 't1', purpose: PURPOSE, command: 'claude', directory: '/home/dev' },
      },
    ]);
  });

  it('a ticket opens one terminal once', async () => {
    const { terminals, attach } = bench();
    await terminals.open(PURPOSE);
    expect(attach('t1')).not.toBeNull();
    expect(attach('t1')).toBeNull();
    expect(attach('never-opened')).toBeNull();
  });

  it('no more than the limit at once', async () => {
    const { terminals, attach } = bench();
    for (let index = 1; index <= MAX_TERMINALS; index += 1) {
      await terminals.open(PURPOSE);
      attach(`t${String(index)}`);
    }
    await expect(terminals.open(PURPOSE)).rejects.toThrow(/Too many terminals/);
  });

  it('runs the proposed command in the shell, at the size of the screen', async () => {
    const { terminals, started, attach } = bench({
      run: 'gh auth login',
      directory: '/repos/shop',
      environment: { CLAUDE_CONFIG_DIR: '/home/dev/account' },
    });
    await terminals.open(PURPOSE);
    attach('t1');
    expect(started[0]?.request).toEqual({
      file: '/bin/sh',
      arguments: ['-c', 'gh auth login'],
      directory: '/repos/shop',
      environment: {
        PATH: '/usr/bin',
        TERM: 'xterm-256color',
        COLORTERM: 'truecolor',
        CLAUDE_CONFIG_DIR: '/home/dev/account',
      },
      columns: 80,
      rows: 24,
    });
  });
});

describe('a terminal in use', () => {
  it('what it says goes to the screen, and what the person types goes to it', async () => {
    const { terminals, started, sent, attach } = bench();
    await terminals.open(PURPOSE);
    const screen = attach('t1');
    started[0]?.say('paste the code:');
    screen?.write('1234\r');
    screen?.resize({ columns: 100, rows: 30 });
    expect(sent).toEqual([{ type: 'output', data: 'paste the code:' }]);
    expect(started[0]?.written).toEqual(['1234\r']);
    expect(started[0]?.sizes).toEqual([[100, 30]]);
  });

  it('nothing typed or said reaches the audit', async () => {
    const { terminals, started, events, attach } = bench();
    await terminals.open(PURPOSE);
    const screen = attach('t1');
    started[0]?.say('your-code-9999');
    screen?.write('typed-secret-8888');
    started[0]?.exit(0);
    expect(JSON.stringify(events)).not.toMatch(/9999|8888/);
    expect(JSON.stringify(terminals.openings())).not.toMatch(/9999|8888/);
  });

  it('the end of the command closes it with its exit code', async () => {
    const { terminals, started, events, sent, attach } = bench();
    await terminals.open(PURPOSE);
    attach('t1');
    started[0]?.exit(3);
    expect(sent).toEqual([{ type: 'exit', exitCode: 3 }]);
    expect(events.at(-1)).toMatchObject({
      type: 'terminal.closed',
      payload: { terminalId: 't1', end: 'exited', exitCode: 3 },
    });
    expect(started[0]?.killed).toBe(0);
  });

  it('closing the panel ends the command, and it is said once', async () => {
    const { terminals, started, events, sent, attach } = bench();
    await terminals.open(PURPOSE);
    const screen = attach('t1');
    screen?.detach();
    screen?.detach();
    started[0]?.exit(129);
    expect(started[0]?.killed).toBe(1);
    expect(sent).toEqual([]);
    expect(events.filter((event) => event.type === 'terminal.closed')).toMatchObject([
      { payload: { end: 'panel_closed', exitCode: null } },
    ]);
  });

  it('after the end nothing is written to a process that is gone', async () => {
    const { terminals, started, attach } = bench();
    await terminals.open(PURPOSE);
    const screen = attach('t1');
    started[0]?.exit(0);
    screen?.write('late');
    screen?.resize(SIZE);
    expect(started[0]?.written).toEqual([]);
    expect(started[0]?.sizes).toEqual([]);
  });

  it('stopping the service ends every terminal', async () => {
    const { terminals, started, attach } = bench();
    await terminals.open(PURPOSE);
    await terminals.open(PURPOSE);
    attach('t1');
    attach('t2');
    terminals.closeAll();
    expect(started.map((pty) => pty.killed)).toEqual([1, 1]);
    expect(terminals.openings().map((opening) => opening.end)).toEqual([
      'service_stopped',
      'service_stopped',
    ]);
  });

  it('a terminal left without an ending by a service that died is told as stopped', async () => {
    const before = bench();
    await before.terminals.open(PURPOSE);
    before.attach('t1');
    const after = createTerminals({
      commandFor: () => Promise.reject(new Error('not asked')),
      spawn: () => {
        throw new Error('not asked');
      },
      shell: '/bin/sh',
      parentEnvironment: {},
      newId: () => 'x',
      record: () => undefined,
      recorded: () => before.events,
    });
    expect(after.openings()).toMatchObject([{ terminalId: 't1', end: 'service_stopped' }]);
    expect(before.terminals.openings()).toMatchObject([{ terminalId: 't1', end: null }]);
  });
});

describe('a ticket nobody used', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('expires', async () => {
    const { terminals, attach } = bench();
    await terminals.open(PURPOSE);
    vi.advanceTimersByTime(TICKET_LIFE_MS);
    expect(attach('t1')).toBeNull();
  });
});

describe('what the command sees', () => {
  it('nothing of the panel, of a parent agent or of the package manager', () => {
    const environment = terminalEnvironment(
      {
        PATH: '/usr/bin',
        HOME: '/home/dev',
        CROWD_CONTROL_HOME: '/home/dev/.crowd-control',
        CLAUDECODE: '1',
        CLAUDE_CODE_MESSAGING_TOKEN: 'x',
        npm_config_prefix: '/x',
        INIT_CWD: '/y',
      },
      {},
    );
    expect(Object.keys(environment).sort()).toEqual(['COLORTERM', 'HOME', 'PATH', 'TERM']);
  });

  it('the account folder of the person survives', () => {
    expect(terminalEnvironment({ CLAUDE_CONFIG_DIR: '/a' }, {})).toMatchObject({
      CLAUDE_CONFIG_DIR: '/a',
    });
  });

  it('the profile of the person is read by the shells that have one', () => {
    expect(shellArguments('/bin/zsh', 'nvm install 22')).toEqual([
      '-l',
      '-i',
      '-c',
      'nvm install 22',
    ]);
    expect(shellArguments('/bin/sh', 'gh auth login')).toEqual(['-c', 'gh auth login']);
  });

  it('the shell is the one of the person', () => {
    expect(terminalShell({ SHELL: '/bin/zsh' })).toBe('/bin/zsh');
    expect(terminalShell({ SHELL: '/bin/zsh', CROWD_CONTROL_TERMINAL_SHELL: '/bin/sh' })).toBe(
      '/bin/sh',
    );
    expect(terminalShell({})).toBe('/bin/sh');
  });
});
