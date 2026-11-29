import { TextLink } from '@crowd-control/ui';
import { useId } from 'react';
import { Link } from 'react-router';
import { CommandToCopy } from '../../components/CommandToCopy.tsx';
import { messages } from '../../messages.ts';
import { MACHINE_PATH } from '../../screenPaths.ts';

const words = messages.accounts;

export interface SignInStepsProps {
  label: string;
  command: string;
}

export function SignInSteps({ label, command }: SignInStepsProps) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4"
    >
      <h3 id={headingId} className="text-dense font-semibold">
        {words.howToSignIn(label)}
      </h3>
      <ol className="flex list-decimal flex-col gap-2 pl-5 text-dense">
        <li>{words.stepTerminal}</li>
        <li>
          <span>{words.stepCommand}</span>
          <CommandToCopy command={command} />
        </li>
        <li>{words.stepSignIn(label)}</li>
        <li>{words.stepCheck(label)}</li>
      </ol>
      <TextLink asChild className="self-start text-dense max-shell:min-h-11">
        <Link to={MACHINE_PATH}>{words.signInHere}</Link>
      </TextLink>
      <p className="text-xs text-ink-muted">{words.noSecrets}</p>
      <p className="text-xs text-ink-muted">{words.mcpAgain}</p>
    </section>
  );
}
