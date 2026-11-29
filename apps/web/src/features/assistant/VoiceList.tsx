import type { AssistantVoice } from '@crowd-control/protocol';
import {
  Button,
  InstallVoiceIcon,
  PreviewVoiceIcon,
  RadioGroup,
  RadioOption,
} from '@crowd-control/ui';
import { messages } from '../../messages.ts';
import { chooseOrInstall, useAssistantVoices } from './useAssistantVoices.ts';
import { detailOf, LANGUAGE_ORDER, refusalOf, sampleOf } from './voiceWords.ts';

const words = messages.voices;

type Voices = ReturnType<typeof useAssistantVoices>;

interface VoiceActions {
  install: Voices['install'];
  preview: Voices['preview'];
  installing: string | null;
}

interface VoiceButtonProps {
  voice: AssistantVoice;
  name: string;
  voiceActions: VoiceActions;
}

function VoiceButton({ voice, name, voiceActions }: VoiceButtonProps) {
  const { install, preview, installing } = voiceActions;
  if (voice.installed) {
    return (
      <Button
        size="sm"
        variant="ghost"
        aria-label={words.preview(voice.label)}
        disabled={preview.isPending}
        onClick={() => {
          preview.mutate({ voiceId: voice.id, text: sampleOf(voice, name) });
        }}
      >
        <PreviewVoiceIcon size="small" />
        {words.listen}
      </Button>
    );
  }
  return (
    <Button
      size="sm"
      variant="ghost"
      aria-label={words.install(voice.label, voice.sizeBytes)}
      disabled={install.isPending}
      onClick={() => {
        install.mutate(voice.id);
      }}
    >
      <InstallVoiceIcon size="small" />
      {installing === voice.id ? words.installingShort : words.download}
    </Button>
  );
}

interface LanguageGroupProps {
  language: (typeof LANGUAGE_ORDER)[number];
  voices: AssistantVoice[];
  name: string;
  voiceActions: VoiceActions;
}

function LanguageGroup({ language, voices, name, voiceActions }: LanguageGroupProps) {
  const group = voices
    .filter((voice) => voice.language === language)
    .sort((left, right) => Number(right.installed) - Number(left.installed));
  if (group.length === 0) return null;
  return (
    <div role="group" aria-label={words.languages[language]} className="flex flex-col gap-2">
      <span className="text-xs font-semibold text-ink-muted">{words.languages[language]}</span>
      {group.map((voice) => (
        <RadioOption
          key={voice.id}
          value={voice.id}
          label={voice.label}
          description={detailOf(voice)}
        >
          <div className="flex gap-1 pl-7">
            <VoiceButton voice={voice} name={name} voiceActions={voiceActions} />
          </div>
        </RadioOption>
      ))}
    </div>
  );
}

export function VoiceList({
  name,
  current,
  saving,
  onChoose,
}: {
  name: string;
  current: string;
  saving: boolean;
  onChoose: (voiceId: string) => void;
}) {
  const { voices, install, preview } = useAssistantVoices();
  if (voices === null) return null;
  const voiceActions = {
    install,
    preview,
    installing: install.isPending ? install.variables : null,
  };
  return (
    <div className="flex flex-col gap-1" data-voice-list="">
      <RadioGroup
        label={words.listLabel}
        value={current}
        disabled={saving || install.isPending}
        onValueChange={(voiceId) => {
          chooseOrInstall({ candidates: voices, install, onChoose }, voiceId);
        }}
        optionsClassName="flex flex-col gap-3"
      >
        {voices.some((voice) => voice.id === current) ? null : (
          <RadioOption value={current} label={current} />
        )}
        {LANGUAGE_ORDER.map((language) => (
          <LanguageGroup
            key={language}
            language={language}
            voices={voices}
            name={name}
            voiceActions={voiceActions}
          />
        ))}
      </RadioGroup>
      {install.isError ? (
        <p role="alert" className="text-xs text-pretty text-danger-ink">
          {refusalOf(install.error)}
        </p>
      ) : null}
    </div>
  );
}
