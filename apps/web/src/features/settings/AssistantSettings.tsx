import { wakePhraseIsShort } from '@crowd-control/assistant-runtime';
import {
  ANSWER_LANGUAGES,
  LONGEST_PROJECT_REQUEST_DELAY_MS,
  PROJECT_REQUEST_DELAY_STEP_MS,
  type AnswerLanguage,
  type AssistantSettings as Settings,
  type AssistantSettingsPatch,
  phraseWithName,
  type SecretFileMode,
  wakePhrasesOf,
} from '@crowd-control/protocol';
import {
  Banner,
  Button,
  Checkbox,
  CloseIcon,
  IconButton,
  SegmentedRadio,
  Select,
  Slider,
  Switch,
  TextField,
  WarningIcon,
} from '@crowd-control/ui';
import { type KeyboardEvent, useState } from 'react';
import { messages } from '../../messages.ts';
import { SpeechRateSlider } from '../assistant/SpeechRateSlider.tsx';
import { VoiceList } from '../assistant/VoiceList.tsx';

const words = messages.settings;
const voiceWords = messages.voices;
const MODELS = [
  { value: 'opus', label: 'Opus' },
  { value: 'sonnet', label: 'Sonnet' },
  { value: 'haiku', label: 'Haiku' },
];
const HALF_HOURS = Array.from({ length: 48 }, (_, index) => {
  const hours = String(Math.floor(index / 2)).padStart(2, '0');
  const time = `${hours}:${index % 2 === 0 ? '00' : '30'}`;
  return { value: time, label: time };
});
const NEW_PHRASE = 'ei {nome}';
const CONVERSATION_SECONDS = [15, 30, 60, 120].map((seconds) => ({
  value: String(seconds),
  label: words.seconds(seconds),
}));

const SECRET_FILE_SEGMENTS: { value: SecretFileMode; label: string }[] = [
  { value: 'names', label: words.secretFilesNames },
  { value: 'read', label: words.secretFilesRead },
];

function folderName(path: string): string {
  return (
    path
      .split('/')
      .filter((part) => part !== '')
      .at(-1) ?? path
  );
}

function SecretFiles({
  projects,
  secretFiles,
  saving,
  save,
}: {
  projects: { id: string; name: string; path: string }[];
  secretFiles: Settings['secretFiles'];
  saving: boolean;
  save: (patch: AssistantSettingsPatch) => void;
}) {
  if (projects.length === 0) return null;
  return (
    <fieldset className="flex flex-col gap-3" disabled={saving}>
      <legend className="text-dense font-medium">{words.secretFiles}</legend>
      <p className="text-xs text-ink-muted">{words.secretFilesHint}</p>
      {projects.map((project) => {
        const folder = folderName(project.path);
        return (
          <SegmentedRadio
            key={project.id}
            label={words.secretFilesOf(project.name)}
            value={secretFiles[folder] ?? 'names'}
            disabled={saving}
            segments={SECRET_FILE_SEGMENTS}
            onValueChange={(mode) => {
              save({ secretFiles: { ...secretFiles, [folder]: mode as SecretFileMode } });
            }}
          />
        );
      })}
    </fieldset>
  );
}

function withOption(options: { value: string; label: string }[], value: string) {
  return options.some((option) => option.value === value)
    ? options
    : [...options, { value, label: value }];
}

interface CommitFieldProps {
  label: string;
  value: string;
  hint?: string;
  placeholder?: string;
  disabled: boolean;
  onCommit: (value: string) => void;
}

function CommitField({ label, value, hint, placeholder, disabled, onCommit }: CommitFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft !== value) onCommit(draft);
    setDraft(null);
  };
  return (
    <TextField
      size="sm"
      label={label}
      value={draft ?? value}
      disabled={disabled}
      {...(hint === undefined ? {} : { hint })}
      {...(placeholder === undefined ? {} : { placeholder })}
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      onBlur={commit}
      onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Enter') commit();
      }}
    />
  );
}

const WHOLE = 100;

function VolumeSlider({
  volume,
  saving,
  save,
}: {
  volume: number;
  saving: boolean;
  save: (patch: AssistantSettingsPatch) => void;
}) {
  const [moving, setMoving] = useState<number | null>(null);
  const percent = moving ?? Math.round(volume * WHOLE);
  return (
    <Slider
      size="sm"
      label={words.speechVolume}
      value={percent}
      valueText={words.percent(percent)}
      disabled={saving}
      onValueChange={setMoving}
      onValueCommit={(value) => {
        setMoving(null);
        save({ speechVolume: value / WHOLE });
      }}
    />
  );
}

function RequestDelaySlider({
  delayMs,
  saving,
  save,
}: {
  delayMs: number;
  saving: boolean;
  save: (patch: AssistantSettingsPatch) => void;
}) {
  const [moving, setMoving] = useState<number | null>(null);
  const shown = moving ?? delayMs;
  return (
    <div className="flex flex-col gap-1">
      <Slider
        size="sm"
        label={words.requestDelay}
        value={shown}
        valueText={words.requestDelayValue(shown)}
        min={0}
        max={LONGEST_PROJECT_REQUEST_DELAY_MS}
        step={PROJECT_REQUEST_DELAY_STEP_MS}
        disabled={saving}
        onValueChange={setMoving}
        onValueCommit={(value) => {
          setMoving(null);
          save({ projectRequestDelayMs: value });
        }}
      />
      <p className="text-xs text-pretty text-ink-muted">{words.requestDelayHint}</p>
    </div>
  );
}

export interface AssistantSettingsProps {
  settings: Settings;
  projects: { id: string; name: string; path: string }[];
  saving: boolean;
  save: (patch: AssistantSettingsPatch) => void;
}

type SectionProps = Omit<AssistantSettingsProps, 'projects'>;

function phraseList(text: string): string[] {
  return text
    .split(',')
    .map((phrase) => phrase.trim())
    .filter((phrase) => phrase !== '');
}

function pathOrNull(path: string): string | null {
  return path.trim() === '' ? null : path.trim();
}

interface PhraseChange {
  index: number;
  phrase: string;
}

function phrasesAfter(phrases: string[], { index, phrase }: PhraseChange): string[] {
  const trimmed = phrase.trim();
  const replacement = trimmed === '' ? [] : [trimmed];
  return phrases.flatMap((each, position) => (position === index ? replacement : [each]));
}

function NameAndWake({ settings, saving, save }: SectionProps) {
  return (
    <>
      <CommitField
        label={words.assistantName}
        hint={words.assistantNameHint}
        value={settings.name}
        disabled={saving}
        onCommit={(name) => {
          if (name.trim() !== '') save({ name: name.trim() });
        }}
      />
      <Switch
        size="sm"
        label={words.nameWatermark}
        description={words.nameWatermarkDescription}
        checked={settings.nameWatermark}
        disabled={saving}
        onCheckedChange={(nameWatermark) => {
          save({ nameWatermark });
        }}
      />
      <Switch
        size="sm"
        label={words.wakeByVoice(wakePhrasesOf(settings)[0] ?? settings.name)}
        description={words.wakeByVoiceDescription}
        checked={settings.wakeByVoice}
        disabled={saving}
        onCheckedChange={(wakeByVoice) => {
          save({ wakeByVoice });
        }}
      />
    </>
  );
}

interface WakePhraseRowProps extends SectionProps {
  phrase: string;
  index: number;
  onChange: (change: PhraseChange) => void;
}

function WakePhraseRow({ settings, saving, phrase, index, onChange }: WakePhraseRowProps) {
  return (
    <div className="flex items-end gap-2">
      <div className="min-w-0 flex-1">
        <CommitField
          label={words.wakePhrase(index + 1)}
          value={phrase}
          disabled={saving}
          onCommit={(next) => {
            onChange({ index, phrase: next });
          }}
        />
      </div>
      <IconButton
        size="sm"
        label={words.removeWakePhrase(phrase)}
        variant="outline"
        disabled={saving || settings.wakePhrases.length === 1}
        onClick={() => {
          onChange({ index, phrase: '' });
        }}
      >
        <CloseIcon />
      </IconButton>
    </div>
  );
}

function WakePhrases(props: SectionProps) {
  const { settings, saving, save } = props;
  const shortPhrases = settings.wakePhrases
    .map((template) => phraseWithName(template, settings.name))
    .filter(wakePhraseIsShort);
  const changePhrase = (change: PhraseChange) => {
    const phrases = phrasesAfter(settings.wakePhrases, change);
    if (phrases.length > 0) save({ wakePhrases: phrases });
  };
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-dense font-medium">{words.wakePhrases}</legend>
      <p className="text-xs text-ink-muted">{words.wakePhrasesHint}</p>
      {settings.wakePhrases.map((phrase, index) => (
        <WakePhraseRow
          key={`${String(index)}:${phrase}`}
          {...props}
          phrase={phrase}
          index={index}
          onChange={changePhrase}
        />
      ))}
      <div>
        <Button
          size="sm"
          disabled={saving}
          onClick={() => {
            save({ wakePhrases: [...settings.wakePhrases, NEW_PHRASE] });
          }}
        >
          {words.addWakePhrase}
        </Button>
      </div>
      {shortPhrases.map((phrase) => (
        <Banner key={phrase} tone="attention" icon={<WarningIcon />}>
          {words.shortWakePhrase(phrase)}
        </Banner>
      ))}
    </fieldset>
  );
}

function ConversationPhrases({ settings, saving, save }: SectionProps) {
  return (
    <>
      <CommitField
        label={words.stopPhrases}
        hint={words.stopPhrasesHint}
        value={settings.stopPhrases.join(', ')}
        disabled={saving}
        onCommit={(text) => {
          save({ stopPhrases: phraseList(text) });
        }}
      />
      <CommitField
        label={words.closingPhrases}
        hint={words.closingPhrasesHint}
        value={settings.closingPhrases.join(', ')}
        disabled={saving}
        onCommit={(text) => {
          save({ closingPhrases: phraseList(text) });
        }}
      />
      <Select
        size="sm"
        label={words.conversationIdle}
        value={String(settings.conversationIdleSeconds)}
        disabled={saving}
        options={withOption(CONVERSATION_SECONDS, String(settings.conversationIdleSeconds))}
        onValueChange={(seconds) => {
          save({ conversationIdleSeconds: Number(seconds) });
        }}
      />
    </>
  );
}

function SpeechSettings({ settings, saving, save }: SectionProps) {
  return (
    <>
      <Switch
        size="sm"
        label={words.voiceOn}
        description={words.voiceOnDescription}
        checked={settings.voiceOn}
        disabled={saving}
        onCheckedChange={(voiceOn) => {
          save({ voiceOn });
        }}
      />
      <VolumeSlider volume={settings.speechVolume} saving={saving} save={save} />
      <SpeechRateSlider
        rate={settings.speechRate}
        saving={saving}
        onSave={(speechRate) => {
          save({ speechRate });
        }}
      />
      <RequestDelaySlider delayMs={settings.projectRequestDelayMs} saving={saving} save={save} />
      <Select
        size="sm"
        label={words.model}
        value={settings.model}
        disabled={saving}
        options={withOption(MODELS, settings.model)}
        onValueChange={(model) => {
          save({ model });
        }}
      />
    </>
  );
}

function VoiceAndLanguage({ settings, saving, save }: SectionProps) {
  return (
    <>
      <div className="flex flex-col gap-1">
        <VoiceList
          name={settings.name}
          current={settings.voice}
          saving={saving}
          onChoose={(voice) => {
            save({ voice });
          }}
        />
        <p className="text-xs text-pretty text-ink-muted">{voiceWords.screenStaysPortuguese}</p>
      </div>
      <SegmentedRadio
        label={voiceWords.answerLanguage}
        value={settings.answerLanguage}
        disabled={saving}
        segments={ANSWER_LANGUAGES.map((language) => ({
          value: language,
          label: voiceWords.answerLanguages[language],
        }))}
        onValueChange={(answerLanguage) => {
          save({ answerLanguage: answerLanguage as AnswerLanguage });
        }}
      />
    </>
  );
}

function PathsAndSending({ settings, saving, save }: SectionProps) {
  return (
    <>
      <CommitField
        label={words.home}
        hint={words.homeHint}
        value={settings.home ?? ''}
        disabled={saving}
        onCommit={(path) => {
          save({ home: pathOrNull(path) });
        }}
      />
      <CommitField
        label={words.personaPath}
        hint={words.personaPathHint}
        value={settings.personaPath ?? ''}
        disabled={saving}
        onCommit={(path) => {
          save({ personaPath: pathOrNull(path) });
        }}
      />
      <Switch
        size="sm"
        label={words.teamsSending}
        description={words.teamsSendingDescription}
        checked={settings.teamsSending}
        disabled={saving}
        onCheckedChange={(teamsSending) => {
          save({ teamsSending });
        }}
      />
      <CommitField
        label={words.allowedConnectors}
        hint={words.allowedConnectorsHint}
        value={settings.allowedConnectors?.join(', ') ?? ''}
        disabled={saving}
        onCommit={(text) => {
          const names = phraseList(text);
          save({ allowedConnectors: names.length === 0 ? null : names });
        }}
      />
    </>
  );
}

function ListeningWeekdays({ settings, saving, save }: SectionProps) {
  const hours = settings.listeningHours;
  return (
    <fieldset className="flex flex-col gap-2" disabled={saving || !hours.enabled}>
      <legend className="text-dense font-medium">{words.weekdaysLabel}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {words.weekdays.map((day, weekday) => (
          <Checkbox
            key={day}
            label={day}
            checked={hours.days.includes(weekday)}
            disabled={saving || !hours.enabled}
            onCheckedChange={(on) => {
              const days = on
                ? [...hours.days, weekday].sort((a, b) => a - b)
                : hours.days.filter((each) => each !== weekday);
              save({ listeningHours: { ...hours, days } });
            }}
          />
        ))}
      </div>
    </fieldset>
  );
}

function ListeningHours(props: SectionProps) {
  const { settings, saving, save } = props;
  const hours = settings.listeningHours;
  return (
    <>
      <Switch
        size="sm"
        label={words.listeningHours}
        description={words.listeningHoursDescription}
        checked={hours.enabled}
        disabled={saving}
        onCheckedChange={(enabled) => {
          save({ listeningHours: { ...hours, enabled } });
        }}
      />
      <div className="flex flex-wrap gap-3">
        <Select
          size="sm"
          label={words.listeningFrom}
          value={hours.start}
          disabled={saving || !hours.enabled}
          options={withOption(HALF_HOURS, hours.start)}
          onValueChange={(start) => {
            save({ listeningHours: { ...hours, start } });
          }}
        />
        <Select
          size="sm"
          label={words.listeningTo}
          value={hours.end}
          disabled={saving || !hours.enabled}
          options={withOption(HALF_HOURS, hours.end)}
          onValueChange={(end) => {
            save({ listeningHours: { ...hours, end } });
          }}
        />
      </div>
      <ListeningWeekdays {...props} />
    </>
  );
}

export function AssistantSettings({ settings, projects, saving, save }: AssistantSettingsProps) {
  const section: SectionProps = { settings, saving, save };
  return (
    <>
      <NameAndWake {...section} />
      <WakePhrases {...section} />
      <ConversationPhrases {...section} />
      <SpeechSettings {...section} />
      <VoiceAndLanguage {...section} />
      <PathsAndSending {...section} />
      <SecretFiles
        projects={projects}
        secretFiles={settings.secretFiles}
        saving={saving}
        save={save}
      />
      <ListeningHours {...section} />
    </>
  );
}
