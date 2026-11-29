import { Slider as RadixSlider } from 'radix-ui';
import { useId } from 'react';
import { type ControlSize, TOUCH_TRACKS, type TouchGrowth } from '../controlSize.ts';
import { cx } from '../cx.ts';
import { FOCUS_RING } from '../focusRing.ts';
import { useBodyTextFor } from '../textScale.ts';
import { useTouchGrowth } from '../touchScope.ts';

const LABEL_CLASSES: Record<ControlSize, string> = {
  sm: 'text-xs text-ink-muted',
  md: 'font-medium text-ink',
};

const VALUE_CLASSES: Record<ControlSize, string> = {
  sm: 'text-xs',
  md: '',
};

const GAPS: Record<ControlSize, string> = {
  sm: 'gap-1',
  md: 'gap-2',
};

export interface SliderProps {
  label: string;
  value: number;
  valueText: string;
  onValueChange: (value: number) => void;
  onValueCommit?: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  className?: string;
  size?: ControlSize;
  touch?: TouchGrowth;
}

const THUMB_CLASSES = cx(
  'block size-4 rounded-full border-2 border-accent bg-accent-contrast shadow-sm',
  'transition-transform duration-150 hover:scale-110',
  FOCUS_RING,
);

function SliderHeading({
  labelId,
  label,
  valueText,
  size,
}: Pick<SliderProps, 'label' | 'valueText'> & { labelId: string; size: ControlSize }) {
  const mediumText = useBodyTextFor(size);
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span id={labelId} className={cx(LABEL_CLASSES[size], mediumText)}>
        {label}
      </span>
      <span
        aria-hidden="true"
        className={cx('text-ink-muted tabular-nums', VALUE_CLASSES[size], mediumText)}
      >
        {valueText}
      </span>
    </div>
  );
}

export function Slider({
  label,
  value,
  valueText,
  onValueChange,
  onValueCommit,
  min = 0,
  max = 100,
  step = 1,
  disabled = false,
  className,
  size = 'md',
  touch,
}: SliderProps) {
  const labelId = useId();
  const growth = useTouchGrowth(touch);
  return (
    <div className={cx('flex min-w-0 flex-col', GAPS[size], className)}>
      <SliderHeading labelId={labelId} label={label} valueText={valueText} size={size} />
      <RadixSlider.Root
        value={[value]}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onValueChange={([next = value]) => {
          onValueChange(next);
        }}
        onValueCommit={([next = value]) => {
          onValueCommit?.(next);
        }}
        className={cx(
          'relative flex h-6 w-full touch-none items-center select-none data-disabled:opacity-50',
          TOUCH_TRACKS[growth],
        )}
      >
        <RadixSlider.Track className="relative h-1.5 grow overflow-hidden rounded-full bg-raised">
          <RadixSlider.Range className="absolute h-full rounded-full bg-accent" />
        </RadixSlider.Track>
        <RadixSlider.Thumb
          aria-labelledby={labelId}
          aria-valuetext={valueText}
          className={THUMB_CLASSES}
        />
      </RadixSlider.Root>
    </div>
  );
}
