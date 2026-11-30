import type { SpeechLanguage } from '@crowd-control/assistant-gate';
import type { BrainEvent } from '@crowd-control/assistant-runtime';
import type { BrainAdapter } from './brain-adapter.ts';
import { noticeMark } from './service-speech.ts';
import type { TerminalBrain } from './terminal-brain.ts';

type Listener = (event: BrainEvent) => void;

function spokenByTheRoot(
  listener: Listener,
  { attached, language }: { attached: () => boolean; language: () => SpeechLanguage },
): Listener {
  const marked = new Set<string>();
  return (event) => {
    if (!attached()) {
      listener(event);
      return;
    }
    if (event.kind === 'piece' && !marked.has(event.turnId)) {
      marked.add(event.turnId);
      listener({ ...event, text: `${noticeMark(language())} ${event.text.trimStart()}` });
      return;
    }
    if (event.kind === 'done' || event.kind === 'failed') marked.delete(event.turnId);
    listener(event.kind === 'done' ? { ...event, notice: true } : event);
  };
}

export interface SyncedBrainParts {
  service: BrainAdapter;
  terminal: TerminalBrain;
  inTerminal: () => boolean;
  project?: () => TerminalBrain | null;
  projects?: {
    listen: (listener: Listener) => () => void;
    interrupt: (turnId: string) => void;
  };
  language?: () => SpeechLanguage;
}

export function createSyncedBrain(parts: SyncedBrainParts): BrainAdapter {
  const { service, terminal, inTerminal } = parts;
  const project = parts.project ?? (() => null);
  const interruptProjects =
    parts.projects?.interrupt ?? ((turnId: string) => project()?.interrupt(turnId));
  const root = {
    attached: () => project() !== null,
    language: parts.language ?? ((): SpeechLanguage => 'pt-BR'),
  };
  return {
    listen: (listener: Listener) => {
      const leaveService = service.listen(spokenByTheRoot(listener, root));
      const leaveTerminal = terminal.listen(spokenByTheRoot(listener, root));
      const leaveProjects = parts.projects?.listen(listener) ?? (() => undefined);
      return () => {
        leaveService();
        leaveTerminal();
        leaveProjects();
      };
    },
    send: (turn) => {
      const attached = project();
      if (attached !== null && turn.answersNotice === undefined) attached.send(turn);
      else if (inTerminal()) terminal.send(turn);
      else service.send(turn);
    },
    interrupt: (turnId) => {
      interruptProjects(turnId);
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
