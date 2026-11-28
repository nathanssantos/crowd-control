import type { OpenedTerminal } from '@crowd-control/protocol';
import { useRef, useState } from 'react';
import { useApiClient } from '../../panelContext.ts';
import { askToOpenTerminal, embeddingWindow } from '../terminal/terminalMessage.ts';

export type Opening =
  | { kind: 'none' }
  | { kind: 'opening' }
  | { kind: 'failed'; error: unknown }
  | { kind: 'to_run'; terminal: OpenedTerminal };

export function useOpenInClaudeCode() {
  const client = useApiClient();
  const busy = useRef(false);
  const [opening, setOpening] = useState<Opening>({ kind: 'none' });
  const open = () => {
    if (busy.current) return;
    busy.current = true;
    setOpening({ kind: 'opening' });
    client
      .assistantOpenInClaudeCode()
      .then(
        (terminal) => {
          const embedder = embeddingWindow(window);
          if (embedder === null) {
            setOpening({ kind: 'to_run', terminal });
            return;
          }
          askToOpenTerminal(embedder, terminal.terminalId);
          setOpening({ kind: 'none' });
        },
        (error: unknown) => {
          setOpening({ kind: 'failed', error });
        },
      )
      .finally(() => {
        busy.current = false;
      });
  };
  return { opening, open };
}
