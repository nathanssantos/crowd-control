import { RadioGroup as RadixRadioGroup } from 'radix-ui';
import { useId } from 'react';
import { TOUCH_TARGET } from '../controlSize.ts';
import { cx } from '../cx.ts';
import { FOCUS_RING } from '../focusRing.ts';

export interface Segment {
  value: string;
  label: string;
  detail?: string;
}

export interface SegmentedRadioProps {
  label: string;
  labelHidden?: boolean;
  value: string | null;
  onValueChange: (value: string) => void;
  segments: Segment[];
  disabled?: boolean;
  className?: string;
}

export function SegmentedRadio({
  label,
  labelHidden = false,
  value,
  onValueChange,
  segments,
  disabled = false,
  className,
}: SegmentedRadioProps) {
  const labelId = useId();
  const detailPrefix = useId();
  return (
    <div className={cx('flex min-w-0 flex-col gap-1', className)}>
      <span id={labelId} className={labelHidden ? 'sr-only' : 'text-xs text-ink-muted'}>
        {label}
      </span>
      <RadixRadioGroup.Root
        aria-labelledby={labelId}
        orientation="horizontal"
        value={value ?? ''}
        onValueChange={onValueChange}
        disabled={disabled}
        className={cx(
          'relative inline-flex gap-1 self-start rounded-md bg-surface p-0.5 max-shell:p-0 pointer-coarse:p-0',
          'after:pointer-events-none after:absolute after:inset-0 after:rounded-md after:border after:border-line-strong',
        )}
      >
        {segments.map((segment) => {
          const detailId = `${detailPrefix}-${segment.value}`;
          return (
            <RadixRadioGroup.Item
              key={segment.value}
              value={segment.value}
              aria-label={segment.label}
              {...(segment.detail === undefined ? {} : { 'aria-describedby': detailId })}
              className={cx(
                'inline-flex min-h-8 flex-col items-start justify-center rounded-sm px-2.5 py-0.5 text-left',
                'text-dense font-medium text-ink-muted transition-colors duration-150 hover:text-ink',
                'disabled:cursor-not-allowed disabled:opacity-60',
                'data-[state=checked]:bg-accent-soft data-[state=checked]:text-accent-ink',
                FOCUS_RING,
                TOUCH_TARGET,
              )}
            >
              <span>{segment.label}</span>
              {segment.detail === undefined ? null : (
                <span id={detailId} className="font-mono text-xs font-normal">
                  {segment.detail}
                </span>
              )}
            </RadixRadioGroup.Item>
          );
        })}
      </RadixRadioGroup.Root>
    </div>
  );
}
