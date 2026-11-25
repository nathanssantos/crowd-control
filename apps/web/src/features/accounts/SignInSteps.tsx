import { Button, CheckIcon } from '@crowd-control/ui';
import { useEffect, useId, useRef, useState } from 'react';
import { messages } from '../../messages.ts';

const words = messages.accounts;

type CopyOutcome = 'none' | 'copied' | 'failed';

export interface SignInStepsProps {
  label: string;
  command: string;
  takesFocus?: boolean;
}

export function SignInSteps({ label, command, takesFocus = false }: SignInStepsProps) {
  const headingId = useId();
  const region = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!takesFocus) return;
    region.current?.scrollIntoView({ block: 'nearest' });
    region.current?.focus({ preventScroll: true });
  }, [takesFocus]);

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
    <section
      ref={region}
      tabIndex={-1}
      aria-labelledby={headingId}
      className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4 focus:outline-2 focus:outline-offset-2 focus:outline-focus"
    >
      <h3 id={headingId} className="text-sm font-semibold">
        {words.howToSignIn(label)}
      </h3>
      <ol className="flex list-decimal flex-col gap-2 pl-5 text-dense">
        <li>{words.stepTerminal}</li>
        <li>
          <span>{words.stepCommand}</span>
          <pre className="relative mt-1 overflow-x-auto rounded-md bg-raised p-2.5 font-mono text-xs">
            <code>{command}</code>
          </pre>
          <span className="mt-1.5 flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={copy}>
              {words.copyCommand}
            </Button>
            <span role="status" className="text-xs text-ink-muted">
              {outcome === 'copied' ? (
                <span className="inline-flex items-center gap-1">
                  <CheckIcon size="small" />
                  {words.commandCopied}
                </span>
              ) : outcome === 'failed' ? (
                words.copyFailed
              ) : null}
            </span>
          </span>
        </li>
        <li>{words.stepSignIn(label)}</li>
        <li>{words.stepCheck(label)}</li>
      </ol>
      <p className="text-xs text-ink-muted">{words.noSecrets}</p>
      <p className="text-xs text-ink-muted">{words.mcpAgain}</p>
    </section>
  );
}
