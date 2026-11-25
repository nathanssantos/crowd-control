import { Switch as RadixSwitch } from 'radix-ui';
import { useId } from 'react';
import { cx } from '../cx.ts';
import { FOCUS_RING } from '../focusRing.ts';

export interface SwitchProps {
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  description?: string;
  className?: string;
}

export function Switch({
  label,
  checked,
  onCheckedChange,
  disabled = false,
  description,
  className,
}: SwitchProps) {
  const id = useId();
  const descriptionId = useId();
  return (
    <span className={cx('flex items-start gap-2.5', className)}>
      <RadixSwitch.Root
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
        {...(description === undefined ? {} : { 'aria-describedby': descriptionId })}
        className={cx(
          'relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-line-strong',
          'bg-raised transition-colors duration-150 data-[state=checked]:border-accent data-[state=checked]:bg-accent',
          'disabled:cursor-not-allowed disabled:opacity-50',
          FOCUS_RING,
        )}
      >
        <RadixSwitch.Thumb
          className={cx(
            'block size-3.5 translate-x-0.5 rounded-full bg-ink-muted transition-transform duration-150',
            'data-[state=checked]:translate-x-4.5 data-[state=checked]:bg-accent-contrast',
          )}
        />
      </RadixSwitch.Root>
      <span className="flex min-w-0 flex-col">
        <label htmlFor={id} className="text-sm font-medium wrap-break-word">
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
