import type { BrainEvent } from '@crowd-control/assistant-runtime';
import type { BrainAdapter } from './brain-adapter.ts';
import type { TerminalBrain } from './terminal-brain.ts';

export function createSyncedBrain(parts: {
  service: BrainAdapter;
  terminal: TerminalBrain;
  inTerminal: () => boolean;
}): BrainAdapter {
  const { service, terminal, inTerminal } = parts;
  return {
    listen: (listener: (event: BrainEvent) => void) => {
      const leaveService = service.listen(listener);
      const leaveTerminal = terminal.listen(listener);
      return () => {
        leaveService();
        leaveTerminal();
      };
    },
    send: (turn) => {
      if (inTerminal()) terminal.send(turn);
      else service.send(turn);
    },
    interrupt: (turnId) => {
      terminal.interrupt(turnId);
      service.interrupt(turnId);
    },
    serviceTurn: (notice) =>
      inTerminal() ? terminal.serviceTurn(notice) : service.serviceTurn(notice),
    busy: () => (inTerminal() ? terminal.busy() : service.busy()),
    release: () => {
      service.release();
    },
    resume: () => {
      service.resume();
    },
    released: () => service.released(),
    lastPersona: () => service.lastPersona(),
    warm: (shape) => service.warm(shape),
  };
}
