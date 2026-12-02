import { useRef, useState } from 'react';
import { useApiClient } from '../../panelContext.ts';

export type Opening =
  | { kind: 'none' }
  | { kind: 'opening' }
  | { kind: 'failed'; error: unknown }
  | { kind: 'to_run'; command: string };

export function useOpenInClaudeCode() {
  const client = useApiClient();
  const busy = useRef(false);
  const [opening, setOpening] = useState<Opening>({ kind: 'none' });
  const run = (work: () => Promise<string | null>, afterCommand?: () => void) => {
    if (busy.current) return;
    busy.current = true;
    setOpening({ kind: 'opening' });
    work()
      .then(
        (command) => {
          if (command === null) {
            setOpening({ kind: 'none' });
            return;
          }
          setOpening({ kind: 'to_run', command });
          afterCommand?.();
        },
        (error: unknown) => {
          setOpening({ kind: 'failed', error });
        },
      )
      .finally(() => {
        busy.current = false;
      });
  };
  const open = (afterCommand?: () => void) => {
    run(async () => {
      const { opened } = await client.assistantOpenInClaudeCode();
      return opened.inVsCode ? null : opened.command;
    }, afterCommand);
  };
  const showCommand = (terminalId: string, afterCommand?: () => void) => {
    run(async () => (await client.terminalOpening(terminalId)).command, afterCommand);
  };
  const showOpened = (opened: { inVsCode: boolean; command: string } | null | undefined) => {
    setOpening(
      opened === null || opened === undefined || opened.inVsCode
        ? { kind: 'none' }
        : { kind: 'to_run', command: opened.command },
    );
  };
  return { opening, open, showCommand, showOpened };
}
