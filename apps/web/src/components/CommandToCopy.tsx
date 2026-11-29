import { Button, CheckIcon } from '@crowd-control/ui';
import { useState } from 'react';
import { messages } from '../messages.ts';

const words = messages.command;

type CopyOutcome = 'none' | 'copied' | 'failed';

function OutcomeWords({ outcome }: { outcome: CopyOutcome }) {
  if (outcome === 'failed') return words.copyFailed;
  if (outcome === 'none') return null;
  return (
    <span className="inline-flex items-center gap-1">
      <CheckIcon size="small" />
      {words.copied}
    </span>
  );
}

export function CommandToCopy({ command }: { command: string }) {
  const [outcome, setOutcome] = useState<CopyOutcome>('none');
  const copy = () => {
    navigator.clipboard.writeText(command).then(
      () => {
        setOutcome('copied');
      },
      () => {
        setOutcome('failed');
      },
    );
  };
  return (
    <>
      <pre className="relative mt-1 overflow-x-auto rounded-md bg-raised p-2.5 font-mono text-xs">
        <code>{command}</code>
      </pre>
      <span className="mt-1.5 flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={copy}>
          {words.copy}
        </Button>
        <span role="status" className="text-xs text-ink-muted">
          <OutcomeWords outcome={outcome} />
        </span>
      </span>
    </>
  );
}
