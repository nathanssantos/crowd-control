import { terminalOpeningsIn } from '@crowd-control/core';
import type {
  CloseTerminalBody,
  DomainEvent,
  EventEnvelope,
  OpenedTerminal,
  TerminalEnd,
  TerminalOpening,
  TerminalPurpose,
} from '@crowd-control/protocol';
import { NotFound, Refused } from './errors.ts';

export const MAX_TERMINALS_TO_FETCH = 4;
export const TICKET_LIFE_MS = 1000 * 30; // 30 s

export interface TerminalCommand {
  command: string;
  directory: string;
}

export interface Terminals {
  open: (purpose: TerminalPurpose) => Promise<OpenedTerminal>;
  fetch: (terminalId: string) => OpenedTerminal | null;
  close: (terminalId: string, ending: CloseTerminalBody) => void;
  openings: () => TerminalOpening[];
  closeAll: () => void;
}

export interface TerminalsOptions {
  commandFor: (purpose: TerminalPurpose) => Promise<TerminalCommand>;
  newId: () => string;
  record: (event: DomainEvent) => void;
  recorded: () => EventEnvelope[];
}

interface Ticket {
  opened: OpenedTerminal;
  expiry: NodeJS.Timeout;
}

function recordClosed(
  options: TerminalsOptions,
  payload: { terminalId: string; end: TerminalEnd; exitCode: number | null },
): void {
  options.record({ type: 'terminal.closed', payload });
}

function requireOpen(options: TerminalsOptions, terminalId: string): void {
  const opening = terminalOpeningsIn(options.recorded()).find(
    (candidate) => candidate.terminalId === terminalId,
  );
  if (!opening) throw new NotFound(`terminal ${terminalId}`);
  if (opening.end !== null) throw new Refused('This terminal already ended.');
}

function exitCodeOf(ending: CloseTerminalBody): number | null {
  return ending.end === 'exited' ? ending.exitCode : null;
}

export function createTerminals(options: TerminalsOptions): Terminals {
  const tickets = new Map<string, Ticket>();

  function takeTicket(terminalId: string): Ticket | null {
    const ticket = tickets.get(terminalId);
    if (!ticket) return null;
    tickets.delete(terminalId);
    clearTimeout(ticket.expiry);
    return ticket;
  }

  function dropUnfetched(terminalId: string): void {
    if (takeTicket(terminalId)) {
      recordClosed(options, { terminalId, end: 'never_fetched', exitCode: null });
    }
  }

  return {
    async open(purpose) {
      if (tickets.size >= MAX_TERMINALS_TO_FETCH) {
        throw new Refused('Too many terminals wait to be opened. Open one first.');
      }
      const { command, directory } = await options.commandFor(purpose);
      const terminalId = options.newId();
      const opened = { terminalId, command, directory };
      options.record({ type: 'terminal.opened', payload: { ...opened, purpose } });
      const expiry = setTimeout(() => {
        dropUnfetched(terminalId);
      }, TICKET_LIFE_MS);
      expiry.unref();
      tickets.set(terminalId, { opened, expiry });
      return opened;
    },

    fetch(terminalId) {
      return takeTicket(terminalId)?.opened ?? null;
    },

    close(terminalId, ending) {
      requireOpen(options, terminalId);
      takeTicket(terminalId);
      recordClosed(options, { terminalId, end: ending.end, exitCode: exitCodeOf(ending) });
    },

    openings: () => terminalOpeningsIn(options.recorded()),

    closeAll() {
      for (const terminalId of [...tickets.keys()]) dropUnfetched(terminalId);
    },
  };
}
