import type { SaveSetupIdentityBody, SetupIdentity } from '@crowd-control/protocol';
import { Banner, Button, TextArea, TextField, WarningIcon } from '@crowd-control/ui';
import { useState } from 'react';
import { FailureNotice } from '../../../components/FailureNotice.tsx';
import { messages } from '../../../messages.ts';
import { useOnceAtATime } from './useOnceAtATime.ts';

const words = messages.setup;

function linesOf(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

export interface IdentityStepProps {
  identity: SetupIdentity;
  foundLogin: string | null;
  save: (body: SaveSetupIdentityBody) => Promise<void>;
}

export function IdentityStep({ identity, foundLogin, save }: IdentityStepProps) {
  const [typedLogin, setTypedLogin] = useState<string | null>(null);
  const [typedEmails, setTypedEmails] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const saving = useOnceAtATime();

  const login = typedLogin ?? identity.login ?? foundLogin ?? '';
  const emails =
    typedEmails ??
    (identity.emails.length > 0 ? identity.emails : identity.suggestedEmails).join('\n');
  const guessed =
    (identity.login === null && typedLogin === null && login !== '') ||
    (identity.emails.length === 0 && typedEmails === null && emails !== '');
  const { refusal } = identity.file;
  const complete =
    linesOf(emails).length > 0 && (identity.provider === null || login.trim() !== '');

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!complete) return;
        saving.run(async () => {
          setSaved(false);
          await save({
            login: identity.provider === null ? null : login.trim(),
            emails: linesOf(emails),
          });
          setTypedLogin(null);
          setTypedEmails(null);
          setSaved(true);
        });
      }}
    >
      <p className="text-dense text-pretty text-ink-muted">{words.identityIntro}</p>
      {refusal === null ? null : (
        <Banner tone="danger" role="alert" icon={<WarningIcon active />}>
          {words.fileRefusals[refusal]}
        </Banner>
      )}
      {identity.provider === null ? null : (
        <TextField
          label={words.identityLogin(identity.provider)}
          value={login}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => {
            setTypedLogin(event.target.value);
          }}
        />
      )}
      <TextArea
        label={words.identityEmails}
        hint={words.identityEmailsHint}
        rows={2}
        value={emails}
        onChange={(event) => {
          setTypedEmails(event.target.value);
        }}
      />
      {guessed ? <p className="text-xs text-ink-muted">{words.identityFound}</p> : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={refusal !== null || saving.busy || !complete}>
          {saving.busy ? words.identitySaving : words.identitySave}
        </Button>
        <span role="status" className="text-xs text-ink-muted">
          {saved ? words.identitySaved : null}
        </span>
      </div>
      {saving.failure === null ? null : (
        <FailureNotice summary={words.identityFailed} error={saving.failure} />
      )}
    </form>
  );
}
