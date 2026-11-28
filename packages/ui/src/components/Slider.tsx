import { Slider as RadixSlider } from 'radix-ui';
import { useId } from 'react';
import { cx } from '../cx.ts';
import { FOCUS_RING } from '../focusRing.ts';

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
}: SliderProps) {
  const labelId = useId();
  return (
    <div className={cx('flex min-w-0 flex-col gap-2', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <span id={labelId} className="text-sm font-medium text-ink">
          {label}
        </span>
        <span aria-hidden="true" className="text-sm text-ink-muted tabular-nums">
          {valueText}
        </span>
      </div>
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
        className="relative flex h-6 w-full touch-none items-center select-none data-disabled:opacity-50 max-shell:h-11"
      >
        <RadixSlider.Track className="relative h-1.5 grow overflow-hidden rounded-full bg-raised">
          <RadixSlider.Range className="absolute h-full rounded-full bg-accent" />
        </RadixSlider.Track>
        <RadixSlider.Thumb
          aria-labelledby={labelId}
          aria-valuetext={valueText}
          className={cx(
            'block size-4 rounded-full border-2 border-accent bg-accent-contrast shadow-sm',
            'transition-transform duration-150 hover:scale-110',
            FOCUS_RING,
          )}
        />
      </RadixSlider.Root>
    </div>
  );
}
