import type { SaveSetupKeyBody, SetupDetails, SetupKey } from '@crowd-control/protocol';
import { Banner, Button, DoneIcon, StateChip, TextField, WarningIcon } from '@crowd-control/ui';
import { useEffect, useRef, useState } from 'react';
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

function KeyRow({ entry, locked, asked, save }: KeyRowProps) {
  const { name } = entry;
  const [value, setValue] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const [replacing, setReplacing] = useState(asked && entry.present);
  const [savedOnce, setSavedOnce] = useState(false);
  const saving = useOnceAtATime();
  const asksValue = !entry.present || replacing;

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

  return (
    <li className="flex flex-col gap-2 py-3" data-key={name}>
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
              onClick={() => {
                setReplacing(true);
              }}
            >
              {words.keyReplace}
            </Button>
          ) : null}
        </span>
      </div>
      {asksValue ? (
        <form
          autoComplete="off"
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (value.trim() !== '') send({ value });
          }}
        >
          <div className="min-w-0 flex-1 basis-56">
            <TextField
              ref={field}
              secret
              label={words.keyValue(name)}
              labelHidden
              value={value}
              disabled={locked || saving.busy}
              onChange={(event) => {
                setValue(event.target.value);
              }}
            />
          </div>
          <Button
            type="submit"
            aria-label={words.keySaveFor(name)}
            disabled={locked || saving.busy || value.trim() === ''}
          >
            {saving.busy ? words.keySaving : words.keySave}
          </Button>
          {entry.hasDefault ? (
            <Button
              variant="ghost"
              aria-label={words.keyUseDefaultFor(name)}
              disabled={locked || saving.busy}
              onClick={() => {
                send({ useDefault: true });
              }}
            >
              {words.keyUseDefault}
            </Button>
          ) : null}
          {replacing ? (
            <Button
              variant="ghost"
              disabled={saving.busy}
              onClick={() => {
                setValue('');
                setReplacing(false);
              }}
            >
              {words.keyCancel}
            </Button>
          ) : null}
        </form>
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
