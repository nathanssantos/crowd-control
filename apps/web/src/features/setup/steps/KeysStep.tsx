import type { SaveSetupKeyBody, SetupDetails, SetupKey } from '@crowd-control/protocol';
import { Banner, Button, DoneIcon, StateChip, TextField, WarningIcon } from '@crowd-control/ui';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { FailureNotice } from '../../../components/FailureNotice.tsx';
import { messages } from '../../../messages.ts';
import { useOnceAtATime } from './useOnceAtATime.ts';

const words = messages.setup;

export interface AskedKey {
  name: string;
  times: number;
}

interface KeyRowProps {
  entry: SetupKey;
  locked: boolean;
  asked: boolean;
  save: (name: string, body: SaveSetupKeyBody) => Promise<void>;
}

interface KeyHeaderProps {
  entry: SetupKey;
  locked: boolean;
  replacing: boolean;
  onReplace: () => void;
}

function KeyHeader({ entry, locked, replacing, onReplace }: KeyHeaderProps) {
  const { name } = entry;
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
      <span className="flex min-w-0 flex-1 basis-56 flex-col gap-0.5">
        <span className="font-mono text-dense font-medium break-all">{name}</span>
        {entry.description === '' ? null : (
          <span className="text-dense wrap-break-word text-ink-muted">{entry.description}</span>
        )}
      </span>
      <span className="flex items-center gap-2">
        <StateChip
          tone={entry.present ? 'success' : 'neutral'}
          icon={entry.present ? <DoneIcon size="small" /> : <WarningIcon size="small" active />}
          label={entry.present ? words.keyPresent : words.keyMissing}
        />
        {entry.present && !replacing ? (
          <Button
            size="sm"
            variant="ghost"
            aria-label={words.keyReplaceFor(name)}
            disabled={locked}
            onClick={onReplace}
          >
            {words.keyReplace}
          </Button>
        ) : null}
      </span>
    </div>
  );
}

interface KeyValueFormProps {
  entry: SetupKey;
  locked: boolean;
  busy: boolean;
  replacing: boolean;
  field: RefObject<HTMLInputElement | null>;
  value: string;
  onValue: (value: string) => void;
  onSend: (body: SaveSetupKeyBody) => void;
  onCancel: () => void;
}

function KeyFormExtras({ entry, locked, busy, replacing, onSend, onCancel }: KeyValueFormProps) {
  return (
    <>
      {entry.hasDefault ? (
        <Button
          variant="ghost"
          aria-label={words.keyUseDefaultFor(entry.name)}
          disabled={locked || busy}
          onClick={() => {
            onSend({ useDefault: true });
          }}
        >
          {words.keyUseDefault}
        </Button>
      ) : null}
      {replacing ? (
        <Button variant="ghost" disabled={busy} onClick={onCancel}>
          {words.keyCancel}
        </Button>
      ) : null}
    </>
  );
}

function KeyValueForm(props: KeyValueFormProps) {
  const { entry, locked, busy, field, value, onValue, onSend } = props;
  const { name } = entry;
  return (
    <form
      autoComplete="off"
      className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (value.trim() !== '') onSend({ value });
      }}
    >
      <div className="min-w-0 flex-1 basis-56">
        <TextField
          ref={field}
          secret
          label={words.keyValue(name)}
          labelHidden
          value={value}
          disabled={locked || busy}
          onChange={(event) => {
            onValue(event.target.value);
          }}
        />
      </div>
      <Button
        type="submit"
        aria-label={words.keySaveFor(name)}
        disabled={locked || busy || value.trim() === ''}
      >
        {busy ? words.keySaving : words.keySave}
      </Button>
      <KeyFormExtras {...props} />
    </form>
  );
}

function useKeyRow({ entry, asked, save }: Omit<KeyRowProps, 'locked'>) {
  const { name } = entry;
  const [value, setValue] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const [replacing, setReplacing] = useState(asked && entry.present);
  const [savedOnce, setSavedOnce] = useState(false);
  const saving = useOnceAtATime();

  useEffect(() => {
    if (!asked) return;
    field.current?.scrollIntoView({ block: 'center' });
    field.current?.focus({ preventScroll: true });
  }, [asked]);

  const send = (body: SaveSetupKeyBody) => {
    saving.run(async () => {
      setValue('');
      setSavedOnce(false);
      await save(name, body);
      setReplacing(false);
      setSavedOnce(true);
    });
  };
  return { value, setValue, field, replacing, setReplacing, savedOnce, saving, send };
}

function KeyRow({ entry, locked, asked, save }: KeyRowProps) {
  const { name } = entry;
  const { value, setValue, field, replacing, setReplacing, savedOnce, saving, send } = useKeyRow({
    entry,
    asked,
    save,
  });

  return (
    <li className="flex flex-col gap-2 py-3" data-key={name}>
      <KeyHeader
        entry={entry}
        locked={locked}
        replacing={replacing}
        onReplace={() => {
          setReplacing(true);
        }}
      />
      {!entry.present || replacing ? (
        <KeyValueForm
          entry={entry}
          locked={locked}
          busy={saving.busy}
          replacing={replacing}
          field={field}
          value={value}
          onValue={setValue}
          onSend={send}
          onCancel={() => {
            setValue('');
            setReplacing(false);
          }}
        />
      ) : null}
      <span role="status" className="text-xs text-ink-muted empty:hidden">
        {savedOnce && entry.present ? words.keySaved(name) : null}
      </span>
      {saving.failure === null ? null : (
        <FailureNotice summary={words.keyFailed(name)} error={saving.failure} />
      )}
    </li>
  );
}

export interface KeysStepProps {
  keys: SetupDetails['keys'];
  asked: AskedKey | null;
  save: (name: string, body: SaveSetupKeyBody) => Promise<void>;
}

export function KeysStep({ keys, asked, save }: KeysStepProps) {
  if (keys.list.length === 0) {
    return <p className="text-dense text-ink-muted">{words.keysNone}</p>;
  }
  const { path, refusal } = keys.file;
  return (
    <>
      <p className="text-dense text-pretty text-ink-muted">{words.keysIntro}</p>
      <p className="text-xs text-ink-muted">
        {words.keysFile}: <span className="font-mono break-all text-ink">{path}</span>
      </p>
      {refusal === null ? null : (
        <Banner tone="danger" role="alert" icon={<WarningIcon active />}>
          {words.fileRefusals[refusal]}
        </Banner>
      )}
      <ul className="flex flex-col divide-y divide-line">
        {keys.list.map((entry) => (
          <KeyRow
            key={entry.name === asked?.name ? `${entry.name}:${String(asked.times)}` : entry.name}
            entry={entry}
            locked={refusal !== null}
            asked={entry.name === asked?.name}
            save={save}
          />
        ))}
      </ul>
    </>
  );
}
