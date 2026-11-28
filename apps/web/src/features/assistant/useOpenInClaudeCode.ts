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
      .then(async ({ terminalId }) => {
        const embedder = embeddingWindow(window);
        if (embedder !== null) {
          askToOpenTerminal(embedder, terminalId);
          setOpening({ kind: 'none' });
          return;
        }
        setOpening({ kind: 'to_run', terminal: await client.terminalOpening(terminalId) });
      })
      .then(
        () => undefined,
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
