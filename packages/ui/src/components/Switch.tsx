import { Switch as RadixSwitch } from 'radix-ui';
import { useId } from 'react';
import type { ControlSize } from '../controlSize.ts';
import { cx } from '../cx.ts';
import { FOCUS_RING } from '../focusRing.ts';
import { useBodyTextFor } from '../textScale.ts';

const TRACKS: Record<ControlSize, string> = {
  sm: 'mt-0.5 h-4 w-7',
  md: 'mt-0.5 h-5 w-9',
};

const THUMBS: Record<ControlSize, string> = {
  sm: 'size-2.5 data-[state=checked]:translate-x-3.5',
  md: 'size-3.5 data-[state=checked]:translate-x-4.5',
};

const LABELS: Record<ControlSize, string> = {
  sm: 'text-dense font-medium',
  md: 'font-medium',
};

export interface SwitchProps {
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  description?: string;
  className?: string;
  size?: ControlSize;
}

export function Switch({
  label,
  checked,
  onCheckedChange,
  disabled = false,
  description,
  className,
  size = 'md',
}: SwitchProps) {
  const labelClasses = cx('wrap-break-word', LABELS[size], useBodyTextFor(size));
  const id = useId();
  const descriptionId = useId();
  return (
    <span className={cx('flex items-start', size === 'sm' ? 'gap-2' : 'gap-2.5', className)}>
      <RadixSwitch.Root
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
        {...(description === undefined ? {} : { 'aria-describedby': descriptionId })}
        className={cx(
          'relative inline-flex shrink-0 items-center rounded-full border border-line-strong',
          TRACKS[size],
          'bg-raised transition-colors duration-150 data-[state=checked]:border-accent data-[state=checked]:bg-accent',
          'disabled:cursor-not-allowed disabled:opacity-50',
          FOCUS_RING,
        )}
      >
        <RadixSwitch.Thumb
          className={cx(
            'block translate-x-0.5 rounded-full bg-ink-muted transition-transform duration-150',
            'data-[state=checked]:bg-accent-contrast',
            THUMBS[size],
          )}
        />
      </RadixSwitch.Root>
      <span className="flex min-w-0 flex-col">
        <label htmlFor={id} className={labelClasses}>
          {label}
        </label>
        {description === undefined ? null : (
          <span id={descriptionId} className="text-xs text-pretty text-ink-muted">
            {description}
          </span>
        )}
      </span>
    </span>
  );
}
