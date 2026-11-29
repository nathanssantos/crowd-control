import { IconButton, PreviewVoiceIcon, Select } from '@crowd-control/ui';
import { messages } from '../../messages.ts';
import { useAssistantVoices } from './useAssistantVoices.ts';
import { detailOf, orderedVoices, refusalOf, sampleOf } from './voiceWords.ts';

const words = messages.voices;
export function VoiceChoice({
  name,
  current,
  saving,
  onChoose,
  labelHidden = true,
}: {
  name: string;
  current: string;
  saving: boolean;
  onChoose: (voiceId: string) => void;
  labelHidden?: boolean;
}) {
  const { voices, install, preview } = useAssistantVoices();
  if (voices === null) return null;
  const ordered = orderedVoices(voices);
  const chosen = ordered.find((voice) => voice.id === current);
  const installing = install.isPending
    ? ordered.find((voice) => voice.id === install.variables)
    : undefined;
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1" data-voice-choice="">
      <div className="flex items-center gap-1">
        <Select
          className="min-w-0 flex-1"
          label={words.control(chosen?.label ?? current)}
          labelHidden={labelHidden}
          size="sm"
          value={current}
          disabled={saving || install.isPending}
          options={[
            ...ordered.map((voice) => ({
              value: voice.id,
              label: voice.label,
              group: words.languages[voice.language],
              detail: detailOf(voice),
            })),
            ...(chosen === undefined ? [{ value: current, label: current }] : []),
          ]}
          onValueChange={(voiceId) => {
            const picked = ordered.find((voice) => voice.id === voiceId);
            if (picked === undefined) return;
            if (picked.installed) {
              onChoose(voiceId);
              return;
            }
            install.mutate(voiceId, {
              onSuccess: () => {
                onChoose(voiceId);
              },
            });
          }}
        />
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
      </div>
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
    </div>
  );
}
