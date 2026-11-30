import { cx, Select, type SelectAppearance } from '@crowd-control/ui';
import { useCallback, useEffect, useRef } from 'react';
import type { SaveOptions } from '../settings/useSaveSettings.ts';
import { messages } from '../../messages.ts';
import { chooseOrInstall, useAssistantVoices } from './useAssistantVoices.ts';
import { detailOf, orderedVoices, refusalOf, sampleOf } from './voiceWords.ts';

const words = messages.voices;

type Voices = ReturnType<typeof useAssistantVoices>;
type Voice = ReturnType<typeof orderedVoices>[number];

interface CurrentVoice {
  current: string;
  chosen: Voice | undefined;
}

function voiceOptions(ordered: Voice[], { current, chosen }: CurrentVoice) {
  return [
    ...ordered.map((voice) => ({
      value: voice.id,
      label: voice.label,
      group: words.languages[voice.language],
      detail: detailOf(voice),
    })),
    ...(chosen === undefined ? [{ value: current, label: current }] : []),
  ];
}

const SAMPLE_DELAY_MS = 300;

function useVoiceSample(name: string, preview: Voices['preview']) {
  const latestPick = useRef<string | null>(null);
  const scheduled = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelScheduled = useCallback(() => {
    if (scheduled.current !== null) clearTimeout(scheduled.current);
    scheduled.current = null;
  }, []);
  useEffect(() => cancelScheduled, [cancelScheduled]);
  return {
    picked: (voiceId: string) => {
      latestPick.current = voiceId;
      cancelScheduled();
    },
    saved: (voice: Voice) => {
      if (latestPick.current !== voice.id) return;
      cancelScheduled();
      scheduled.current = setTimeout(() => {
        scheduled.current = null;
        preview.mutate({ voiceId: voice.id, text: sampleOf(voice, name) });
      }, SAMPLE_DELAY_MS);
    },
  };
}

interface VoiceChange {
  ordered: Voice[];
  install: Voices['install'];
  onChoose: (voiceId: string, options: SaveOptions) => void;
  sample: ReturnType<typeof useVoiceSample>;
}

function changeVoice({ ordered, install, onChoose, sample }: VoiceChange, voiceId: string) {
  const picked = ordered.find((voice) => voice.id === voiceId);
  if (picked === undefined) return;
  sample.picked(voiceId);
  chooseOrInstall(
    {
      candidates: ordered,
      install,
      onChoose: (accepted) => {
        onChoose(accepted, {
          onSaved: () => {
            sample.saved(picked);
          },
        });
      },
    },
    voiceId,
  );
}

interface InstallStatusProps {
  installing: Voice | undefined;
  install: Voices['install'];
}

function InstallStatus({ installing, install }: InstallStatusProps) {
  return (
    <>
      {installing === undefined ? null : (
        <p aria-live="polite" className="text-xs text-ink-muted">
          {words.installing(installing.label, installing.sizeBytes)}
        </p>
      )}
      {install.isError ? (
        <p role="alert" className="text-xs text-pretty text-danger-ink">
          {refusalOf(install.error)}
        </p>
      ) : null}
    </>
  );
}

export function VoiceChoice({
  name,
  current,
  saving,
  onChoose,
  labelHidden = true,
  appearance = 'field',
}: {
  name: string;
  current: string;
  saving: boolean;
  onChoose: (voiceId: string, options: SaveOptions) => void;
  labelHidden?: boolean;
  appearance?: SelectAppearance;
}) {
  const { voices, install, preview } = useAssistantVoices();
  const sample = useVoiceSample(name, preview);
  if (voices === null) return null;
  const ordered = orderedVoices(voices);
  const chosen = ordered.find((voice) => voice.id === current);
  const installing = install.isPending
    ? ordered.find((voice) => voice.id === install.variables)
    : undefined;
  return (
    <div
      className={cx('flex flex-col gap-1', appearance === 'field' && 'min-w-0 flex-1')}
      data-voice-choice=""
    >
      <div className="flex items-center gap-1">
        <Select
          className={appearance === 'field' ? 'min-w-0 flex-1' : undefined}
          appearance={appearance}
          label={words.control(chosen?.label ?? current)}
          labelHidden={labelHidden}
          size="sm"
          value={current}
          disabled={saving || install.isPending}
          options={voiceOptions(ordered, { current, chosen })}
          onValueChange={(voiceId) => {
            changeVoice({ ordered, install, onChoose, sample }, voiceId);
          }}
        />
      </div>
      <InstallStatus installing={installing} install={install} />
    </div>
  );
}
