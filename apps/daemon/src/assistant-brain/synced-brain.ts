import type { BrainEvent } from '@crowd-control/assistant-runtime';
import type { BrainAdapter } from './brain-adapter.ts';
import type { TerminalBrain } from './terminal-brain.ts';

export function createSyncedBrain(parts: {
  service: BrainAdapter;
  terminal: TerminalBrain;
  inTerminal: () => boolean;
  project?: () => TerminalBrain | null;
  projects?: { listen: (listener: (event: BrainEvent) => void) => () => void };
}): BrainAdapter {
  const { service, terminal, inTerminal } = parts;
  const project = parts.project ?? (() => null);
  return {
    listen: (listener: (event: BrainEvent) => void) => {
      const leaveService = service.listen(listener);
      const leaveTerminal = terminal.listen(listener);
      const leaveProjects = parts.projects?.listen(listener) ?? (() => undefined);
      return () => {
        leaveService();
        leaveTerminal();
        leaveProjects();
      };
    },
    send: (turn) => {
      const attached = project();
      if (attached !== null) attached.send(turn);
      else if (inTerminal()) terminal.send(turn);
      else service.send(turn);
    },
    interrupt: (turnId) => {
      project()?.interrupt(turnId);
      terminal.interrupt(turnId);
      service.interrupt(turnId);
    },
    serviceTurn: (notice) =>
      inTerminal() ? terminal.serviceTurn(notice) : service.serviceTurn(notice),
    busy: () => (project()?.busy() ?? false) || (inTerminal() ? terminal.busy() : service.busy()),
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
