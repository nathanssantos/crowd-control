import type { Account, MachineCheck } from '@crowd-control/protocol';
import {
  Button,
  CommandIcon,
  DoneIcon,
  OutsideLinkIcon,
  StateChip,
  TextLink,
  WarningIcon,
} from '@crowd-control/ui';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { messages } from '../../messages.ts';
import { accountLabel, identityLine } from '../accounts/accountWords.ts';
import { useOnceAtATime } from '../setup/steps/useOnceAtATime.ts';
import { useApiClient } from '../../panelContext.ts';

const words = messages.machine;

function claudeWords(claudeCode: MachineCheck['claudeCode']): string {
  if (claudeCode.path === null) return words.claudeMissing;
  if (claudeCode.version === null) return words.claudeFoundWithoutVersion;
  return words.claudeFound(claudeCode.version);
}

interface SignInButtonProps {
  label: string;
  canSignIn: boolean;
  onSignIn: () => void;
}

function SignInButton({ label, canSignIn, onSignIn }: SignInButtonProps) {
  return (
    <Button size="sm" aria-label={words.signInFor(label)} disabled={!canSignIn} onClick={onSignIn}>
      <CommandIcon size="button" />
      {words.signIn}
    </Button>
  );
}

function AccountLine({
  account,
  canSignIn,
  onSignIn,
}: {
  account: Account;
  canSignIn: boolean;
  onSignIn: () => void;
}) {
  const client = useApiClient();
  const checking = useOnceAtATime();
  const label = accountLabel(account);
  const signedIn = account.identity !== null;
  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="flex min-w-0 flex-1 basis-56 flex-col gap-0.5">
          <span className="text-dense font-medium wrap-break-word">{label}</span>
          <span className="flex items-center gap-1 text-dense wrap-break-word text-ink-muted">
            {signedIn ? <DoneIcon className="text-success-ink" /> : <WarningIcon active />}
            {identityLine(account)}
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            aria-label={words.checkAccountFor(label)}
            disabled={checking.busy}
            onClick={() => {
              checking.run(async () => {
                await client.checkAccount(account.id);
              });
            }}
          >
            {words.checkAccount}
          </Button>
          {signedIn ? null : (
            <SignInButton label={label} canSignIn={canSignIn} onSignIn={onSignIn} />
          )}
        </span>
      </div>
      {checking.failure === null ? null : (
        <FailureNotice summary={words.checkAccountFailed} error={checking.failure} />
      )}
    </li>
  );
}

export interface ClaudeStepProps {
  claudeCode: MachineCheck['claudeCode'];
  accounts: Account[];
  canSignIn: boolean;
  onSignIn: (accountId: string) => void;
}

export function ClaudeStep({ claudeCode, accounts, canSignIn, onSignIn }: ClaudeStepProps) {
  const found = claudeCode.path !== null;
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <StateChip
          tone={found ? 'success' : 'neutral'}
          icon={found ? <DoneIcon size="small" /> : <WarningIcon size="small" active />}
          label={claudeWords(claudeCode)}
        />
        {claudeCode.path === null ? (
          <TextLink
            href={words.claudeInstallUrl}
            target="_blank"
            rel="noreferrer"
            className="text-dense max-shell:min-h-11"
          >
            {words.claudeInstall}
            <OutsideLinkIcon size="small" />
          </TextLink>
        ) : (
          <span className="min-w-0 font-mono text-xs break-all text-ink-muted">
            {claudeCode.path}
          </span>
        )}
      </div>
      <ul aria-label={words.accountsLabel} className="flex flex-col divide-y divide-line">
        {accounts.map((account) => (
          <AccountLine
            key={account.id}
            account={account}
            canSignIn={found && canSignIn}
            onSignIn={() => {
              onSignIn(account.id);
            }}
          />
        ))}
      </ul>
      <p className="text-xs text-pretty text-ink-muted">{words.signInNote}</p>
    </>
  );
}
