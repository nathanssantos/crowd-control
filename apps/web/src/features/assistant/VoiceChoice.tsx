import { cx, IconButton, PreviewVoiceIcon, Select, type SelectAppearance } from '@crowd-control/ui';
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

interface PreviewButtonProps {
  name: string;
  current: string;
  chosen: Voice | undefined;
  preview: Voices['preview'];
}

function PreviewButton({ name, current, chosen, preview }: PreviewButtonProps) {
  return (
    <IconButton
      label={words.preview(chosen?.label ?? current)}
      size="sm"
      disabled={chosen === undefined || !chosen.installed || preview.isPending}
      onClick={() => {
        if (chosen === undefined) return;
        preview.mutate({
          voiceId: chosen.id,
          text: sampleOf(chosen, name),
        });
      }}
    >
      <PreviewVoiceIcon />
    </IconButton>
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
  onChoose: (voiceId: string) => void;
  labelHidden?: boolean;
  appearance?: SelectAppearance;
}) {
  const { voices, install, preview } = useAssistantVoices();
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
            chooseOrInstall({ candidates: ordered, install, onChoose }, voiceId);
          }}
        />
        <PreviewButton name={name} current={current} chosen={chosen} preview={preview} />
      </div>
      <InstallStatus installing={installing} install={install} />
    </div>
  );
}
