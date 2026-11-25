import { CheckIcon, ChooseIcon } from '../icons.ts';
import { Select as RadixSelect } from 'radix-ui';
import { useId } from 'react';
import { cx } from '../cx.ts';
import { FOCUS_RING, TOUCH_TARGET } from '../focusRing.ts';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export type SelectSize = 'sm' | 'md';

const SIZE_CLASSES: Record<SelectSize, string> = {
  sm: 'min-h-8 px-2 text-dense',
  md: 'min-h-9 px-3 text-sm',
};

const LABEL_CLASSES: Record<SelectSize, string> = {
  sm: 'text-xs text-ink-muted',
  md: 'text-sm font-medium text-ink',
};

export interface SelectProps {
  label: string;
  labelHidden?: boolean;
  value: string;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  size?: SelectSize;
  labelBeside?: boolean;
  labelClassName?: string;
  className?: string;
}

export function Select({
  label,
  labelHidden = false,
  value,
  onValueChange,
  options,
  placeholder,
  disabled = false,
  size = 'md',
  labelBeside = false,
  labelClassName,
  className,
}: SelectProps) {
  const triggerId = useId();
  return (
    <div
      className={cx(
        'flex min-w-0',
        labelBeside ? 'items-center gap-2' : 'flex-col gap-0.5',
        className,
      )}
    >
      <label
        htmlFor={triggerId}
        className={cx(
          labelHidden ? 'sr-only' : LABEL_CLASSES[size],
          labelBeside && 'shrink-0',
          labelClassName,
        )}
      >
        {label}
      </label>
      <RadixSelect.Root value={value} onValueChange={onValueChange} disabled={disabled}>
        <RadixSelect.Trigger
          id={triggerId}
          className={cx(
            'inline-flex w-full min-w-0 items-center justify-between gap-2 rounded-md border border-line-strong',
            'bg-surface text-left text-ink transition-colors duration-150 hover:bg-raised',
            'disabled:cursor-not-allowed disabled:opacity-60 data-placeholder:text-ink-muted',
            FOCUS_RING,
            TOUCH_TARGET,
            SIZE_CLASSES[size],
          )}
        >
          <span className="min-w-0 truncate">
            <RadixSelect.Value {...(placeholder === undefined ? {} : { placeholder })} />
          </span>
          <RadixSelect.Icon className="shrink-0 text-ink-muted">
            <ChooseIcon />
          </RadixSelect.Icon>
        </RadixSelect.Trigger>
        <RadixSelect.Portal>
          <RadixSelect.Content
            position="popper"
            sideOffset={4}
            collisionPadding={8}
            className={cx(
              'z-80 max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width)',
              'overflow-hidden rounded-lg border border-line bg-overlay text-ink shadow-lg motion-safe:animate-fade-in',
            )}
          >
            <RadixSelect.Viewport className="p-1">
              {options.map((option) => (
                <RadixSelect.Item
                  key={option.value}
                  value={option.value}
                  disabled={option.disabled === true}
                  className={cx(
                    'flex min-h-9 items-center justify-between gap-3 rounded-sm px-2 text-sm select-none max-shell:min-h-11',
                    'data-disabled:opacity-60 data-highlighted:bg-accent-soft data-highlighted:text-accent-ink',
                    'data-highlighted:outline-none',
                  )}
                >
                  <RadixSelect.ItemText>{option.label}</RadixSelect.ItemText>
                  <RadixSelect.ItemIndicator>
                    <CheckIcon />
                  </RadixSelect.ItemIndicator>
                </RadixSelect.Item>
              ))}
            </RadixSelect.Viewport>
          </RadixSelect.Content>
        </RadixSelect.Portal>
      </RadixSelect.Root>
    </div>
  );
}
