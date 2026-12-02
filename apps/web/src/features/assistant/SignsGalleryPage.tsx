import { Button, cx, SegmentedRadio, Select, Slider, Switch, TextField } from '@crowd-control/ui';
import { type RefObject, type SyntheticEvent, useEffect, useRef, useState } from 'react';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { messages } from '../../messages.ts';
import { signsGalleryWords } from './signsGalleryWords.ts';
import { FACE_LOOKS, type FaceLook } from './faceMotion.ts';
import type { FaceLevels } from './faceRenderer.ts';
import { OscilloscopeLine } from './OscilloscopeLine.tsx';
import { isSignId, SIGN_IDS } from './signs/signLibrary.ts';
import { DEFAULT_HOLD_MS, type FaceSign } from './signs/signMotion.ts';
import type { Conversation } from './signs/stateShapes.ts';
import { TEXT_LIMIT } from './signs/strokeFont.ts';
import { HERSHEY_ACKNOWLEDGEMENT } from './signs/strokeFontGlyphs.ts';
import { SignsGuessStrip } from './SignsGuessStrip.tsx';
import {
  CONVERSATIONS,
  GALLERY_SIZES,
  type GalleryQuery,
  type GallerySize,
  galleryQueryOf,
} from './signsGalleryQuery.ts';
import {
  SPECTRUM_FRAME_MS,
  recordedLevelOf,
  SPECTRUM_PRESETS,
  type SpectrumPreset,
  spectrumOf,
} from './spectrumPresets.ts';
import { THEME_LINE_COLOR } from './tokenColors.ts';

const words = signsGalleryWords;
const WHOLE = 100;
const MS_PER_SECOND = 1000;

const FACE_FRAMES: Record<GallerySize, string> = {
  compact: 'size-42 rounded-full',
  tab: 'h-36 w-138 rounded-xl',
  wide: 'h-125 w-300 rounded-xl',
};

function isLook(value: string): value is FaceLook {
  return FACE_LOOKS.some((look) => look === value);
}

function isConversation(value: string): value is Conversation {
  return CONVERSATIONS.some((conversation) => conversation === value);
}

function isSpectrum(value: string): value is SpectrumPreset {
  return SPECTRUM_PRESETS.some((preset) => preset === value);
}

function isSize(value: string): value is GallerySize {
  return GALLERY_SIZES.some((size) => size === value);
}

function signAskedBy(asked: GalleryQuery): FaceSign | null {
  if (asked.sign !== null && isSignId(asked.sign)) {
    return { kind: 'symbol', id: asked.sign, holdMs: DEFAULT_HOLD_MS };
  }
  if (asked.text !== null) return { kind: 'text', text: asked.text, holdMs: DEFAULT_HOLD_MS };
  return null;
}

interface GallerySettings {
  look: FaceLook;
  conversation: Conversation;
  stateShapes: boolean;
  hearingWhileThinking: boolean;
  level: number;
  spectrum: SpectrumPreset;
  size: GallerySize;
  reducedMotion: boolean;
}

type ChangeSettings = (change: Partial<GallerySettings>) => void;

interface RecordedLevelsOptions {
  level: number;
  spectrum: SpectrumPreset;
  stillAt: number | null;
}

function useRecordedLevels({ level, spectrum, stillAt }: RecordedLevelsOptions) {
  const levels = useRef<FaceLevels | null>(null);
  useEffect(() => {
    const started = performance.now();
    const feed = () => {
      const elapsedMs = stillAt === null ? performance.now() - started : stillAt * MS_PER_SECOND;
      const bands = spectrumOf(spectrum, elapsedMs);
      const heard = recordedLevelOf(spectrum, elapsedMs) ?? level;
      levels.current = {
        input: heard,
        output: heard,
        at: 0,
        ...(bands === null ? {} : { inputBands: bands, outputBands: bands }),
      };
    };
    feed();
    const timer = setInterval(feed, SPECTRUM_FRAME_MS);
    return () => {
      clearInterval(timer);
    };
  }, [level, spectrum, stillAt]);
  return levels;
}

interface SettingsControlsProps {
  settings: GallerySettings;
  onChange: ChangeSettings;
}

function FaceStateControls({ settings, onChange }: SettingsControlsProps) {
  return (
    <>
      <SegmentedRadio
        className="max-w-full overflow-x-auto"
        label={words.look}
        value={settings.look}
        onValueChange={(value) => {
          if (isLook(value)) onChange({ look: value });
        }}
        segments={FACE_LOOKS.map((value) => ({
          value,
          label: messages.assistant.states[value],
        }))}
      />
      <SegmentedRadio
        label={words.conversation}
        value={settings.conversation}
        onValueChange={(value) => {
          if (isConversation(value)) onChange({ conversation: value });
        }}
        segments={CONVERSATIONS.map((value) => ({ value, label: words.conversations[value] }))}
      />
      <SegmentedRadio
        label={words.size}
        value={settings.size}
        onValueChange={(value) => {
          if (isSize(value)) onChange({ size: value });
        }}
        segments={GALLERY_SIZES.map((value) => ({ value, label: words.sizes[value] }))}
      />
    </>
  );
}

function LineControls({ settings, onChange }: SettingsControlsProps) {
  const percent = Math.round(settings.level * WHOLE);
  return (
    <>
      <Slider
        className="w-48"
        label={words.level}
        value={percent}
        valueText={messages.assistant.percent(percent)}
        onValueChange={(value) => {
          onChange({ level: value / WHOLE });
        }}
      />
      <Select
        size="sm"
        className="w-60"
        label={words.spectrum}
        value={settings.spectrum}
        onValueChange={(value) => {
          if (isSpectrum(value)) onChange({ spectrum: value });
        }}
        options={SPECTRUM_PRESETS.map((value) => ({ value, label: words.spectra[value] }))}
      />
      <Switch
        label={words.reducedMotion}
        checked={settings.reducedMotion}
        onCheckedChange={(reducedMotion) => {
          onChange({ reducedMotion });
        }}
      />
      <Switch
        label={words.stateShapes}
        checked={settings.stateShapes}
        onCheckedChange={(stateShapes) => {
          onChange({ stateShapes });
        }}
      />
    </>
  );
}

interface FacePreviewProps {
  settings: GallerySettings;
  levels: RefObject<FaceLevels | null>;
  sign: FaceSign | null;
  stillAt: number | null;
}

function FacePreview({ settings, levels, sign, stillAt }: FacePreviewProps) {
  return (
    <div className="flex justify-center">
      <div
        data-face-size={settings.size}
        className={cx(
          'relative max-w-full shrink-0 overflow-hidden bg-surface',
          FACE_FRAMES[settings.size],
        )}
      >
        <OscilloscopeLine
          state={settings.look}
          levels={levels}
          reducedMotion={settings.reducedMotion}
          lineColor={THEME_LINE_COLOR}
          conversation={settings.conversation}
          stateShapes={settings.stateShapes}
          hearingWhileThinking={settings.hearingWhileThinking}
          sign={sign}
          {...(stillAt === null ? {} : { stillAt })}
        />
      </div>
    </div>
  );
}

function SignButtons({ onSign }: { onSign: (sign: FaceSign) => void }) {
  return (
    <section aria-labelledby="signs-title" className="flex flex-col gap-2">
      <h2 id="signs-title" className="text-dense font-semibold">
        {words.signs}
      </h2>
      <ul className="flex flex-wrap gap-2">
        {SIGN_IDS.map((id) => (
          <li key={id}>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                onSign({ kind: 'symbol', id, holdMs: DEFAULT_HOLD_MS });
              }}
            >
              {words.signNames[id]}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

interface TextSignFormProps {
  firstText: string;
  onSign: (sign: FaceSign) => void;
}

function TextSignForm({ firstText, onSign }: TextSignFormProps) {
  const [text, setText] = useState(firstText);
  const write = (event: SyntheticEvent) => {
    event.preventDefault();
    if (text.trim() !== '') onSign({ kind: 'text', text, holdMs: DEFAULT_HOLD_MS });
  };
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={write}>
      <TextField
        className="w-64"
        label={words.text}
        hint={words.textHint}
        maxLength={TEXT_LIMIT}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
        }}
      />
      <Button type="submit" size="sm" variant="primary">
        {words.write}
      </Button>
    </form>
  );
}

function FontCredit() {
  return (
    <section aria-labelledby="font-title" className="flex flex-col gap-1">
      <h2 id="font-title" className="text-dense font-semibold">
        {words.fontTitle}
      </h2>
      <p className="text-xs text-ink-muted">{words.fontNote}</p>
      <p lang="en" className="text-xs text-ink-muted">
        {HERSHEY_ACKNOWLEDGEMENT}
      </p>
    </section>
  );
}

export function SignsGalleryPage() {
  const [asked] = useState(() => galleryQueryOf(window.location.search));
  const [settings, setSettings] = useState<GallerySettings>(() => ({
    look: asked.look,
    conversation: asked.conversation,
    stateShapes: asked.stateShapes,
    hearingWhileThinking: asked.hearingWhileThinking,
    level: asked.level,
    spectrum: asked.spectrum,
    size: asked.size,
    reducedMotion: asked.reducedMotion,
  }));
  const [sign, setSign] = useState<FaceSign | null>(() => signAskedBy(asked));
  const levels = useRecordedLevels({ ...settings, stillAt: asked.stillAt });
  useDocumentTitle(words.title);
  const change: ChangeSettings = (patch) => {
    setSettings((current) => ({ ...current, ...patch }));
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-310 flex-col gap-4 px-3 py-4">
        <header className="flex flex-col gap-1">
          <h1 className="text-sm font-semibold tracking-title">{words.title}</h1>
          <p className="text-dense text-ink-muted">{words.intro}</p>
        </header>
        <FacePreview settings={settings} levels={levels} sign={sign} stillAt={asked.stillAt} />
        <div className="flex flex-wrap items-end gap-4">
          <FaceStateControls settings={settings} onChange={change} />
          <LineControls settings={settings} onChange={change} />
        </div>
        {asked.guessStrip ? (
          <SignsGuessStrip
            levels={levels}
            reducedMotion={settings.reducedMotion}
            stateShapes={settings.stateShapes}
            stillAt={asked.stillAt}
          />
        ) : null}
        <SignButtons onSign={setSign} />
        <TextSignForm firstText={asked.text ?? ''} onSign={setSign} />
        <FontCredit />
      </div>
    </div>
  );
}
