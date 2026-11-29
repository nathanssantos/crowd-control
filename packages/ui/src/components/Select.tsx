import { CheckIcon, ChooseIcon } from '../icons.ts';
import { Select as RadixSelect } from 'radix-ui';
import { useId } from 'react';
import {
  CONTROL_HEIGHTS,
  type ControlSize,
  TOUCH_TARGETS,
  type TouchGrowth,
} from '../controlSize.ts';
import { cx } from '../cx.ts';
import { FOCUS_RING } from '../focusRing.ts';
import { useBodyText, useBodyTextFor } from '../textScale.ts';
import { useTouchGrowth } from '../touchScope.ts';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
  detail?: string;
}

function groupsOf(
  options: readonly SelectOption[],
): { name: string | null; options: SelectOption[] }[] {
  const groups: { name: string | null; options: SelectOption[] }[] = [];
  for (const option of options) {
    const name = option.group ?? null;
    const last = groups.at(-1);
    if (last?.name === name) last.options.push(option);
    else groups.push({ name, options: [option] });
  }
  return groups;
}

export type SelectSize = ControlSize;

const SIZE_CLASSES: Record<SelectSize, string> = {
  sm: 'px-2 text-dense',
  md: 'px-3',
};

const LABEL_CLASSES: Record<SelectSize, string> = {
  sm: 'text-xs text-ink-muted',
  md: 'font-medium text-ink',
};

export type SelectAppearance = 'field' | 'quiet';

const APPEARANCE_CLASSES: Record<SelectAppearance, string> = {
  field: 'border-line-strong bg-surface hover:bg-raised',
  quiet: 'border-transparent bg-transparent hover:bg-raised',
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
  prefix?: string;
  className?: string;
  touch?: TouchGrowth;
  appearance?: SelectAppearance;
}

function SelectItem({ option }: { option: SelectOption }) {
  const bodyText = useBodyText();
  return (
    <RadixSelect.Item
      value={option.value}
      disabled={option.disabled === true}
      className={cx(
        'flex min-h-9 items-center justify-between gap-3 rounded-sm px-2 select-none max-shell:min-h-11',
        bodyText,
        'data-disabled:opacity-60 data-highlighted:bg-accent-soft data-highlighted:text-accent-ink',
        'data-highlighted:outline-none',
      )}
    >
      <span className="flex min-w-0 items-baseline gap-2">
        <RadixSelect.ItemText>{option.label}</RadixSelect.ItemText>
        {option.detail === undefined ? null : (
          <span className="truncate text-xs text-ink-muted">{option.detail}</span>
        )}
      </span>
      <RadixSelect.ItemIndicator>
        <CheckIcon />
      </RadixSelect.ItemIndicator>
    </RadixSelect.Item>
  );
}

function SelectOptions({ options }: { options: readonly SelectOption[] }) {
  return groupsOf(options).map((group) => {
    const items = group.options.map((option) => <SelectItem key={option.value} option={option} />);
    if (group.name === null) return items;
    return (
      <RadixSelect.Group key={group.name}>
        <RadixSelect.Label className="px-2 pt-2 pb-1 text-xs font-semibold text-ink-muted">
          {group.name}
        </RadixSelect.Label>
        {items}
      </RadixSelect.Group>
    );
  });
}

function SelectPopup({ options }: { options: readonly SelectOption[] }) {
  return (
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
          <SelectOptions options={options} />
        </RadixSelect.Viewport>
      </RadixSelect.Content>
    </RadixSelect.Portal>
  );
}

function SelectShownValue({ prefix, placeholder }: Pick<SelectProps, 'prefix' | 'placeholder'>) {
  return (
    <span className="min-w-0 truncate">
      {prefix === undefined ? null : (
        <span className="text-ink-muted">
          {prefix} <span aria-hidden="true">·</span>{' '}
        </span>
      )}
      <RadixSelect.Value {...(placeholder === undefined ? {} : { placeholder })} />
    </span>
  );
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
  prefix,
  className,
  touch,
  appearance = 'field',
}: SelectProps) {
  const growth = useTouchGrowth(touch);
  const mediumText = useBodyTextFor(size);
  const triggerId = useId();
  return (
    <div className={cx('flex min-w-0 flex-col gap-0.5', className)}>
      <label
        htmlFor={triggerId}
        className={labelHidden ? 'sr-only' : cx(LABEL_CLASSES[size], mediumText)}
      >
        {label}
      </label>
      <RadixSelect.Root value={value} onValueChange={onValueChange} disabled={disabled}>
        <RadixSelect.Trigger
          id={triggerId}
          className={cx(
            'inline-flex w-full min-w-0 items-center justify-between gap-2 rounded-md border',
            'text-left text-ink transition-colors duration-150',
            APPEARANCE_CLASSES[appearance],
            'disabled:cursor-not-allowed disabled:opacity-60 data-placeholder:text-ink-muted',
            FOCUS_RING,
            TOUCH_TARGETS[growth],
            CONTROL_HEIGHTS[size],
            SIZE_CLASSES[size],
            mediumText,
          )}
        >
          <SelectShownValue prefix={prefix} placeholder={placeholder} />
          <RadixSelect.Icon className="shrink-0 text-ink-muted">
            <ChooseIcon />
          </RadixSelect.Icon>
        </RadixSelect.Trigger>
        <SelectPopup options={options} />
      </RadixSelect.Root>
    </div>
  );
}
