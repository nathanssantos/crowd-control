import type { OpenedTerminal, TerminalPurpose } from '@crowd-control/protocol';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useApiClient } from '../../../panelContext.ts';

export const TERMINAL_OPENINGS_KEY = ['terminal-openings'];

export type TerminalDeskState =
  | { kind: 'none' }
  | { kind: 'opening'; purpose: TerminalPurpose }
  | { kind: 'failed'; purpose: TerminalPurpose; error: unknown }
  | { kind: 'running'; purpose: TerminalPurpose; terminal: OpenedTerminal }
  | {
      kind: 'ended';
      purpose: TerminalPurpose;
      terminal: OpenedTerminal;
      exitCode: number | null;
    };

export interface TerminalDesk {
  state: TerminalDeskState;
  busy: boolean;
  open: (purpose: TerminalPurpose) => void;
  ended: (exitCode: number | null) => void;
  close: () => void;
}

export function useTerminalDesk(onEnded: (purpose: TerminalPurpose) => void): TerminalDesk {
  const client = useApiClient();
  const queries = useQueryClient();
  const opening = useRef(false);
  const [state, setState] = useState<TerminalDeskState>({ kind: 'none' });

  const auditChanged = () => {
    void queries.invalidateQueries({ queryKey: TERMINAL_OPENINGS_KEY });
  };

  return {
    state,
    busy: state.kind === 'opening' || state.kind === 'running',
    open: (purpose) => {
      if (opening.current || state.kind === 'running') return;
      opening.current = true;
      setState({ kind: 'opening', purpose });
      client
        .openTerminal(purpose)
        .then(
          (terminal) => {
            setState({ kind: 'running', purpose, terminal });
          },
          (error: unknown) => {
            setState({ kind: 'failed', purpose, error });
          },
        )
        .finally(() => {
          opening.current = false;
        });
    },
    ended: (exitCode) => {
      setState((before) =>
        before.kind === 'running' ? { ...before, kind: 'ended', exitCode } : before,
      );
      if (state.kind === 'running') onEnded(state.purpose);
      auditChanged();
    },
    close: () => {
      if (state.kind === 'running') onEnded(state.purpose);
      setState({ kind: 'none' });
      auditChanged();
    },
  };
}
