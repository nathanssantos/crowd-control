import type { AssistantVoice, VoiceLanguage } from '@crowd-control/protocol';
import { IconButton, PreviewVoiceIcon, Select } from '@crowd-control/ui';
import { ApiError } from '../../api/errors.ts';
import { messages } from '../../messages.ts';
import { useAssistantVoices } from './useAssistantVoices.ts';

const words = messages.voices;
const LANGUAGE_ORDER: readonly VoiceLanguage[] = ['pt-BR', 'en-US', 'en-GB'];

function orderedVoices(voices: readonly AssistantVoice[]): AssistantVoice[] {
  return LANGUAGE_ORDER.flatMap((language) =>
    voices
      .filter((voice) => voice.language === language)
      .sort((left, right) => Number(right.installed) - Number(left.installed)),
  );
}

function detailOf(voice: AssistantVoice): string {
  return [
    words.accents[voice.language],
    voice.grade === null ? null : words.grade(voice.grade),
    voice.installed ? null : words.toDownload(voice.sizeBytes),
  ]
    .filter((part): part is string => part !== null)
    .join(' · ');
}

function refusalOf(error: unknown): string {
  const code = error instanceof ApiError ? error.code : '';
  return code in words.refusals
    ? words.refusals[code as keyof typeof words.refusals]
    : words.refusals.other;
}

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
              text:
                chosen.language === 'pt-BR'
                  ? words.samplePortuguese(name)
                  : words.sampleEnglish(name),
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
