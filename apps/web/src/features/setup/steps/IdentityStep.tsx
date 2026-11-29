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

interface IdentityTyping {
  identity: SetupIdentity;
  foundLogin: string | null;
  typedLogin: string | null;
  typedEmails: string | null;
}

function identityDraft({ identity, foundLogin, typedLogin, typedEmails }: IdentityTyping) {
  const login = typedLogin ?? identity.login ?? foundLogin ?? '';
  const knownEmails = identity.emails.length > 0 ? identity.emails : identity.suggestedEmails;
  const emails = typedEmails ?? knownEmails.join('\n');
  const loginGuessed = identity.login === null && typedLogin === null && login !== '';
  const emailsGuessed = identity.emails.length === 0 && typedEmails === null && emails !== '';
  const loginReady = identity.provider === null || login.trim() !== '';
  return {
    login,
    emails,
    guessed: loginGuessed || emailsGuessed,
    complete: linesOf(emails).length > 0 && loginReady,
  };
}

interface SaveRowProps {
  disabled: boolean;
  busy: boolean;
  saved: boolean;
}

function SaveRow({ disabled, busy, saved }: SaveRowProps) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="submit" disabled={disabled}>
        {busy ? words.identitySaving : words.identitySave}
      </Button>
      <span role="status" className="text-xs text-ink-muted">
        {saved ? words.identitySaved : null}
      </span>
    </div>
  );
}

interface IdentityFieldsProps {
  provider: SetupIdentity['provider'];
  login: string;
  emails: string;
  onLogin: (login: string) => void;
  onEmails: (emails: string) => void;
}

function IdentityFields({ provider, login, emails, onLogin, onEmails }: IdentityFieldsProps) {
  return (
    <>
      {provider === null ? null : (
        <TextField
          label={words.identityLogin(provider)}
          value={login}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => {
            onLogin(event.target.value);
          }}
        />
      )}
      <TextArea
        label={words.identityEmails}
        hint={words.identityEmailsHint}
        rows={2}
        value={emails}
        onChange={(event) => {
          onEmails(event.target.value);
        }}
      />
    </>
  );
}

function useIdentityForm({ identity, foundLogin, save }: IdentityStepProps) {
  const [typedLogin, setTypedLogin] = useState<string | null>(null);
  const [typedEmails, setTypedEmails] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const saving = useOnceAtATime();
  const draft = identityDraft({ identity, foundLogin, typedLogin, typedEmails });
  const submit = () => {
    if (!draft.complete) return;
    saving.run(async () => {
      setSaved(false);
      await save({
        login: identity.provider === null ? null : draft.login.trim(),
        emails: linesOf(draft.emails),
      });
      setTypedLogin(null);
      setTypedEmails(null);
      setSaved(true);
    });
  };
  return { ...draft, setTypedLogin, setTypedEmails, saved, saving, submit };
}

export function IdentityStep(props: IdentityStepProps) {
  const { identity } = props;
  const form = useIdentityForm(props);
  const { refusal } = identity.file;

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        form.submit();
      }}
    >
      <p className="text-dense text-pretty text-ink-muted">{words.identityIntro}</p>
      {refusal === null ? null : (
        <Banner tone="danger" role="alert" icon={<WarningIcon active />}>
          {words.fileRefusals[refusal]}
        </Banner>
      )}
      <IdentityFields
        provider={identity.provider}
        login={form.login}
        emails={form.emails}
        onLogin={form.setTypedLogin}
        onEmails={form.setTypedEmails}
      />
      {form.guessed ? <p className="text-xs text-ink-muted">{words.identityFound}</p> : null}
      <SaveRow
        disabled={refusal !== null || form.saving.busy || !form.complete}
        busy={form.saving.busy}
        saved={form.saved}
      />
      {form.saving.failure === null ? null : (
        <FailureNotice summary={words.identityFailed} error={form.saving.failure} />
      )}
    </form>
  );
}
