import { basename } from 'node:path';
import { terminalOpeningsIn } from '@crowd-control/core';
import type {
  DomainEvent,
  EventEnvelope,
  OpenedTerminal,
  TerminalEnd,
  TerminalOpening,
  TerminalPurpose,
  TerminalServerMessage,
  TerminalSize,
} from '@crowd-control/protocol';
import type { PtyProcess, SpawnPty } from './pty.ts';
import { Refused } from './session-manager.ts';

export const MAX_TERMINALS = 4;
export const TICKET_LIFE_MS = 1000 * 30; // 30 s
const DEFAULT_SHELL = '/bin/sh';
const SHELLS_WITH_PROFILE: ReadonlySet<string> = new Set(['bash', 'zsh']);
const HIDDEN_VARIABLE =
  /^(?:CLAUDECODE$|CLAUDE_CODE_|CLAUDE_AGENT_SDK_|CROWD_CONTROL_|npm_|PNPM_|INIT_CWD$)/i;

export interface TerminalCommand {
  shown: string;
  run: string;
  directory: string;
  environment: Record<string, string>;
}

export interface TerminalAttachment {
  write: (data: string) => void;
  resize: (size: TerminalSize) => void;
  detach: () => void;
}

export interface Terminals {
  open: (purpose: TerminalPurpose) => Promise<OpenedTerminal>;
  attach: (
    terminalId: string,
    size: TerminalSize,
    send: (message: TerminalServerMessage) => void,
  ) => TerminalAttachment | null;
  openings: () => TerminalOpening[];
  closeAll: () => void;
}

export interface TerminalsOptions {
  commandFor: (purpose: TerminalPurpose) => Promise<TerminalCommand>;
  spawn: SpawnPty;
  shell: string;
  parentEnvironment: NodeJS.ProcessEnv;
  newId: () => string;
  record: (event: DomainEvent) => void;
  recorded: () => EventEnvelope[];
}

interface Ticket {
  purpose: TerminalPurpose;
  command: TerminalCommand;
  expiry: NodeJS.Timeout;
}

export function terminalEnvironment(
  parent: NodeJS.ProcessEnv,
  extra: Record<string, string>,
): Record<string, string> {
  const environment: Record<string, string> = {};
  for (const [name, value] of Object.entries(parent)) {
    if (value !== undefined && !HIDDEN_VARIABLE.test(name)) environment[name] = value;
  }
  return { ...environment, TERM: 'xterm-256color', COLORTERM: 'truecolor', ...extra };
}

export function terminalShell(environment: NodeJS.ProcessEnv): string {
  return environment.CROWD_CONTROL_TERMINAL_SHELL ?? environment.SHELL ?? DEFAULT_SHELL;
}

export function shellArguments(shell: string, command: string): string[] {
  return SHELLS_WITH_PROFILE.has(basename(shell)) ? ['-l', '-i', '-c', command] : ['-c', command];
}

export function createTerminals(options: TerminalsOptions): Terminals {
  const tickets = new Map<string, Ticket>();
  const running = new Map<string, { process: PtyProcess; end: (end: TerminalEnd) => void }>();

  return {
    async open(purpose) {
      if (tickets.size + running.size >= MAX_TERMINALS) {
        throw new Refused('Too many terminals are open. Close one first.');
      }
      const command = await options.commandFor(purpose);
      const terminalId = options.newId();
      const expiry = setTimeout(() => tickets.delete(terminalId), TICKET_LIFE_MS);
      expiry.unref();
      tickets.set(terminalId, { purpose, command, expiry });
      return { terminalId, command: command.shown, directory: command.directory };
    },

    attach(terminalId, size, send) {
      const ticket = tickets.get(terminalId);
      if (!ticket) return null;
      tickets.delete(terminalId);
      clearTimeout(ticket.expiry);
      const { command, purpose } = ticket;
      const process = options.spawn({
        file: options.shell,
        arguments: shellArguments(options.shell, command.run),
        directory: command.directory,
        environment: terminalEnvironment(options.parentEnvironment, command.environment),
        columns: size.columns,
        rows: size.rows,
      });
      options.record({
        type: 'terminal.opened',
        payload: { terminalId, purpose, command: command.shown, directory: command.directory },
      });
      const close = (end: TerminalEnd, exitCode: number | null) => {
        if (!running.delete(terminalId)) return;
        options.record({ type: 'terminal.closed', payload: { terminalId, end, exitCode } });
        if (end !== 'exited') process.kill();
      };
      running.set(terminalId, {
        process,
        end: (end) => {
          close(end, null);
        },
      });
      process.onOutput((data) => {
        if (running.has(terminalId)) send({ type: 'output', data });
      });
      process.onExit((exitCode) => {
        if (!running.has(terminalId)) return;
        close('exited', exitCode);
        send({ type: 'exit', exitCode });
      });
      const whileRunning = (action: () => void) => {
        if (running.has(terminalId)) action();
      };
      return {
        write: (data) => {
          whileRunning(() => {
            process.write(data);
          });
        },
        resize: (next) => {
          whileRunning(() => {
            process.resize(next.columns, next.rows);
          });
        },
        detach: () => {
          close('panel_closed', null);
        },
      };
    },

    openings: () =>
      terminalOpeningsIn(options.recorded()).map((opening) =>
        opening.end === null && !running.has(opening.terminalId)
          ? { ...opening, end: 'service_stopped' }
          : opening,
      ),

    closeAll() {
      for (const ticket of tickets.values()) clearTimeout(ticket.expiry);
      tickets.clear();
      for (const terminal of [...running.values()]) terminal.end('service_stopped');
    },
  };
}
