import type { LevelsFrame } from '@crowd-control/protocol';
import { cx, SegmentedRadio, Slider, Switch } from '@crowd-control/ui';
import { useEffect, useRef, useState } from 'react';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { messages } from '../../messages.ts';
import { FACE_LOOKS, type FaceLook } from './faceMotion.ts';
import { OscilloscopeLine } from './OscilloscopeLine.tsx';
import { GALLERY_SIZES, type GallerySize, galleryQueryOf } from './signsGalleryQuery.ts';
import { THEME_LINE_COLOR } from './tokenColors.ts';

const words = messages.signsGallery;
const WHOLE = 100;

const FACE_FRAMES: Record<GallerySize, string> = {
  compact: 'size-42 rounded-full',
  tab: 'h-36 w-138 rounded-xl',
  wide: 'h-125 w-300 rounded-xl',
};

function isLook(value: string): value is FaceLook {
  return FACE_LOOKS.some((look) => look === value);
}

function isSize(value: string): value is GallerySize {
  return GALLERY_SIZES.some((size) => size === value);
}

export function SignsGalleryPage() {
  const [asked] = useState(() => galleryQueryOf(window.location.search));
  const [look, setLook] = useState<FaceLook>(asked.look);
  const [level, setLevel] = useState(asked.level);
  const [size, setSize] = useState<GallerySize>(asked.size);
  const [reducedMotion, setReducedMotion] = useState(asked.reducedMotion);
  const levels = useRef<LevelsFrame | null>(null);
  useDocumentTitle(words.title);

  useEffect(() => {
    levels.current = { input: level, output: level, at: 0 };
  }, [level]);

  const percent = Math.round(level * WHOLE);
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-310 flex-col gap-4 px-3 py-4">
        <header className="flex flex-col gap-1">
          <h1 className="text-base font-semibold tracking-title">{words.title}</h1>
          <p className="text-sm text-ink-muted">{words.intro}</p>
        </header>
        <div className="flex justify-center">
          <div
            data-face-size={size}
            className={cx(
              'relative max-w-full shrink-0 overflow-hidden bg-surface',
              FACE_FRAMES[size],
            )}
          >
            <OscilloscopeLine
              state={look}
              levels={levels}
              reducedMotion={reducedMotion}
              lineColor={THEME_LINE_COLOR}
              {...(asked.stillAt === null ? {} : { stillAt: asked.stillAt })}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <SegmentedRadio
            label={words.look}
            value={look}
            onValueChange={(value) => {
              if (isLook(value)) setLook(value);
            }}
            segments={FACE_LOOKS.map((value) => ({
              value,
              label: messages.assistant.states[value],
            }))}
          />
          <SegmentedRadio
            label={words.size}
            value={size}
            onValueChange={(value) => {
              if (isSize(value)) setSize(value);
            }}
            segments={GALLERY_SIZES.map((value) => ({ value, label: words.sizes[value] }))}
          />
          <Slider
            className="w-48"
            label={words.level}
            value={percent}
            valueText={messages.assistant.percent(percent)}
            onValueChange={(value) => {
              setLevel(value / WHOLE);
            }}
          />
          <Switch
            label={words.reducedMotion}
            checked={reducedMotion}
            onCheckedChange={setReducedMotion}
          />
        </div>
      </div>
    </div>
  );
}
