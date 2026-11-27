import type { OpenedTerminal, TerminalPurpose } from '@crowd-control/protocol';
import { useRef, useState } from 'react';
import { useApiClient } from '../../panelContext.ts';
import { askToOpenTerminal, embeddingWindow } from './terminalMessage.ts';

export type TerminalHandoffState =
  | { kind: 'none' }
  | { kind: 'opening'; purpose: TerminalPurpose }
  | { kind: 'failed'; purpose: TerminalPurpose; error: unknown }
  | { kind: 'sent'; purpose: TerminalPurpose; terminal: OpenedTerminal }
  | { kind: 'shown'; purpose: TerminalPurpose; terminal: OpenedTerminal };

export interface TerminalHandoff {
  state: TerminalHandoffState;
  busy: boolean;
  open: (purpose: TerminalPurpose) => void;
  close: () => void;
}

export function useTerminalHandoff(): TerminalHandoff {
  const client = useApiClient();
  const opening = useRef(false);
  const [state, setState] = useState<TerminalHandoffState>({ kind: 'none' });

  return {
    state,
    busy: state.kind === 'opening',
    open: (purpose) => {
      if (opening.current) return;
      opening.current = true;
      setState({ kind: 'opening', purpose });
      client
        .openTerminal(purpose)
        .then(
          (terminal) => {
            const embedder = embeddingWindow(window);
            if (embedder === null) {
              setState({ kind: 'shown', purpose, terminal });
              return;
            }
            askToOpenTerminal(embedder, terminal.terminalId);
            setState({ kind: 'sent', purpose, terminal });
          },
          (error: unknown) => {
            setState({ kind: 'failed', purpose, error });
          },
        )
        .finally(() => {
          opening.current = false;
        });
    },
    close: () => {
      setState({ kind: 'none' });
    },
  };
}
