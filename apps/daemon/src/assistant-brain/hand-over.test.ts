import { mkdtempSync, readFileSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  AssistantCommand,
  DomainEvent,
  EventEnvelope,
  TerminalPurpose,
} from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import {
  createHandOver,
  shellQuoted,
  terminalHookCurlConfig,
  terminalHookSettings,
} from './hand-over.ts';

const SECRET = 'tool-secret-0123456789-abcdefghijklmnopqrstuvwxyz';

function setup(
  options: {
    sessionId?: string | null;
    failOpen?: boolean;
    synced?: boolean;
    session?: { model: string; effort: string | null };
    claimed?: boolean;
  } = {},
) {
  const dataDirectory = mkdtempSync(join(tmpdir(), 'crowd-control-hand-over-'));
  const events: DomainEvent[] = [];
  const opened: TerminalPurpose[] = [];
  const asked: AssistantCommand[] = [];
  const brain = { released: 0, resumed: 0 };
  const service = createHandOver({
    home: () => '/home/dev/assistant',
    dataDirectory,
    sessionId: () => (options.sessionId === undefined ? 'claude-7' : options.sessionId),
    configDirectory: () => '/accounts/work',
    persona: () => ({ name: 'Case', prompt: "Fala curta, sem 'aspas'." }),
    toolsUrl: 'http://127.0.0.1:4317/mcp/assistant',
    toolsSecret: SECRET,
    ...(options.synced
      ? { hookUrl: 'http://127.0.0.1:4317/hooks/assistant-terminal', rules: 'Regras fixas.' }
      : {}),
    ...(options.session === undefined
      ? {}
      : { sessionOptions: () => options.session ?? { model: '', effort: null } }),
    openTerminal: (purpose) => {
      opened.push(purpose);
      return options.failOpen
        ? Promise.reject(new Error('Too many terminals'))
        : Promise.resolve({
            terminalId: 'terminal-1',
            command: 'claude --resume claude-7',
            directory: '/home/dev/assistant',
          });
    },
    ...(options.claimed === undefined
      ? {}
      : {
          commands: {
            run: (command: AssistantCommand) => {
              asked.push(command);
              return Promise.resolve(
                options.claimed === true
                  ? { outcome: 'done' as const, message: null }
                  : { outcome: 'expired' as const, message: null },
              );
            },
          },
        }),
    release: () => {
      brain.released += 1;
    },
    resume: () => {
      brain.resumed += 1;
    },
    record: (event) => events.push(event),
  });
  return { service, events, opened, brain, dataDirectory, asked };
}

function envelope(event: DomainEvent): EventEnvelope {
  return { ...event, id: 1, at: '2026-11-28T12:00:00.000Z', stream: 'terminals' };
}

describe('open in Claude Code', () => {
  it('the command resumes the conversation in the home, with the account, persona and tool server', async () => {
    const { service } = setup();
    const { command, directory } = await service.commandFor();
    expect(directory).toBe('/home/dev/assistant');
    expect(command).toMatch(
      /^CLAUDE_CONFIG_DIR='\/accounts\/work' claude --resume 'claude-7' --name 'Case' --append-system-prompt /u,
    );
    expect(command).toContain(shellQuoted("Seu nome é Case.\n\nFala curta, sem 'aspas'."));
    expect(command).not.toContain(SECRET);
    const file = /--mcp-config '([^']+)'/u.exec(command)?.[1] ?? '';
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      mcpServers: {
        assistant: {
          type: 'http',
          url: 'http://127.0.0.1:4317/mcp/assistant',
          headers: { authorization: `Bearer ${SECRET}` },
        },
      },
    });
  });

  it('synced, the terminal gets its own hooks and the fixed rules, and the files go away when it comes back', async () => {
    const { service } = setup({ synced: true });
    const { command } = await service.commandFor();
    expect(command).toContain(
      shellQuoted("Regras fixas.\n\nSeu nome é Case.\n\nFala curta, sem 'aspas'."),
    );
    const settingsFile = /--settings '([^']+)'/u.exec(command)?.[1] ?? '';
    expect(statSync(settingsFile).mode & 0o777).toBe(0o600);
    const settings = JSON.parse(readFileSync(settingsFile, 'utf8')) as ReturnType<
      typeof terminalHookSettings
    >;
    expect(Object.keys(settings.hooks)).toEqual([
      'SessionStart',
      'UserPromptSubmit',
      'PermissionRequest',
      'PostToolBatch',
      'Stop',
      'StopFailure',
      'SessionEnd',
    ]);
    expect(settings.hooks.UserPromptSubmit).toEqual([
      {
        hooks: [
          { type: 'command', command: expect.stringContaining('--config') as unknown, timeout: 20 },
        ],
      },
    ]);
    expect(settings.hooks.Stop?.[0]).toMatchObject({ hooks: [{ async: true }] });
    expect(settings.hooks.SessionStart?.[0]).toEqual({
      hooks: [
        { type: 'command', command: expect.stringContaining('--config') as unknown, timeout: 5 },
      ],
    });
    const curlFile =
      /--config '([^']+)'/u.exec(JSON.stringify(settings).replaceAll('\\', ''))?.[1] ?? '';
    expect(readFileSync(curlFile, 'utf8')).toBe(
      terminalHookCurlConfig('http://127.0.0.1:4317/hooks/assistant-terminal', SECRET),
    );
    expect(command).not.toContain(SECRET);
    await service.open();
    service.takeBack('asked');
    expect(existsSync(settingsFile)).toBe(false);
    expect(existsSync(curlFile)).toBe(false);
  });

  it('the terminal opens with the model and the effort the face has, and no effort flag when none is set', async () => {
    const withEffort = await setup({
      session: { model: 'opus', effort: 'high' },
    }).service.commandFor();
    expect(withEffort.command).toMatch(/--model 'opus' --effort 'high'$/u);
    const without = await setup({
      session: { model: 'sonnet', effort: null },
    }).service.commandFor();
    expect(without.command).toMatch(/--model 'sonnet'$/u);
    expect((await setup().service.commandFor()).command).not.toContain('--model');
  });

  it('a VS Code window of the folder claims the terminal and opens it', async () => {
    const { service, asked } = setup({ claimed: true });
    const result = await service.open();
    expect(asked).toEqual([
      { kind: 'open_terminal', terminalId: 'terminal-1', directory: '/home/dev/assistant' },
    ]);
    expect(result.opened).toEqual({
      terminalId: 'terminal-1',
      inVsCode: true,
      command: 'claude --resume claude-7',
    });
  });

  it('when no window claims it in time, the command to run by hand is offered', async () => {
    const { service } = setup({ claimed: false });
    expect((await service.open()).opened).toEqual({
      terminalId: 'terminal-1',
      inVsCode: false,
      command: 'claude --resume claude-7',
    });
    expect(service.current()).toEqual({ terminalId: 'terminal-1', sessionId: 'claude-7' });
  });

  it('opening releases the conversation and opens a terminal for it', async () => {
    const { service, events, opened, brain } = setup();
    expect(await service.open()).toMatchObject({ terminalId: 'terminal-1', sessionId: 'claude-7' });
    expect(brain.released).toBe(1);
    expect(opened).toEqual([{ kind: 'assistant_conversation' }]);
    expect(events).toEqual([
      {
        type: 'assistant.handed_over',
        payload: { terminalId: 'terminal-1', sessionId: 'claude-7' },
      },
    ]);
    expect(service.current()).toEqual({ terminalId: 'terminal-1', sessionId: 'claude-7' });
    await expect(service.open()).rejects.toThrow(/already open/u);
  });

  it('with no conversation yet, nothing opens', async () => {
    const { service, brain } = setup({ sessionId: null });
    await expect(service.open()).rejects.toThrow(/no conversation/u);
    await expect(service.commandFor()).rejects.toThrow(/no conversation/u);
    expect(brain.released).toBe(0);
  });

  it('a terminal that could not open gives the conversation back at once', async () => {
    const { service, brain } = setup({ failOpen: true });
    await expect(service.open()).rejects.toThrow(/Too many/u);
    expect(brain.resumed).toBe(1);
    expect(service.current()).toBeNull();
  });

  it('the service takes it back when the terminal closes, and removes the tools file', async () => {
    const { service, events, brain } = setup();
    await service.open();
    const { command } = await service.commandFor();
    const file = /--mcp-config '([^']+)'/u.exec(command)?.[1] ?? '';
    service.watch(
      envelope({
        type: 'terminal.closed',
        payload: { terminalId: 'other', end: 'exited', exitCode: 0 },
      }),
    );
    expect(service.current()).not.toBeNull();
    service.watch(
      envelope({
        type: 'terminal.closed',
        payload: { terminalId: 'terminal-1', end: 'exited', exitCode: 0 },
      }),
    );
    expect(service.current()).toBeNull();
    expect(existsSync(file)).toBe(false);
    expect(brain.resumed).toBe(1);
    expect(events.at(-1)).toEqual({
      type: 'assistant.taken_back',
      payload: { sessionId: 'claude-7', reason: 'terminal_closed' },
    });
  });

  it('the service takes it back when the Claude Code session in the home ends', async () => {
    const { service, events } = setup();
    await service.open();
    const seen = (directory: string, id: string) =>
      envelope({
        type: 'terminal.session_seen',
        payload: {
          session: {
            id,
            projectId: null,
            directory,
            title: null,
            state: 'working',
            waiting: null,
            agents: [],
            startedAt: '',
            lastActivityAt: '',
          },
        },
      });
    service.watch(seen('/repos/shop', 'shop-1'));
    service.watch(envelope({ type: 'terminal.session_closed', payload: { terminalId: 'shop-1' } }));
    expect(service.current()).not.toBeNull();
    service.watch(seen('/home/dev/assistant', 'assistant-1'));
    service.watch(
      envelope({ type: 'terminal.session_closed', payload: { terminalId: 'assistant-1' } }),
    );
    expect(service.current()).toBeNull();
    expect(events.at(-1)).toMatchObject({ payload: { reason: 'session_ended' } });
  });

  it('take it back by hand; with nothing handed over, nothing happens', async () => {
    const { service, brain } = setup();
    expect(service.takeBack('asked')).toBe(false);
    service.watch(
      envelope({
        type: 'terminal.closed',
        payload: { terminalId: 'terminal-1', end: 'exited', exitCode: 0 },
      }),
    );
    await service.open();
    expect(service.takeBack('asked')).toBe(true);
    expect(brain.resumed).toBe(1);
  });

  it('the default account has no config folder in the command', async () => {
    const dataDirectory = mkdtempSync(join(tmpdir(), 'crowd-control-hand-over-'));
    const service = createHandOver({
      home: () => '/home/dev/assistant',
      dataDirectory,
      sessionId: () => 'claude-7',
      configDirectory: () => null,
      persona: () => ({ name: 'Case', prompt: '' }),
      toolsUrl: 'http://x',
      toolsSecret: SECRET,
      openTerminal: () => Promise.reject(new Error('unused')),
      release: () => undefined,
      resume: () => undefined,
      record: () => undefined,
    });
    expect((await service.commandFor()).command.startsWith("claude --resume 'claude-7'")).toBe(
      true,
    );
  });
});
