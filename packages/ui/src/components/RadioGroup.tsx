import { RadioGroup as RadixRadioGroup } from 'radix-ui';
import { type ReactNode, useId, useRef } from 'react';
import { cx } from '../cx.ts';
import { FOCUS_RING } from '../focusRing.ts';
import { useBodyText } from '../textScale.ts';
import { OptionBody } from './OptionBody.tsx';

interface RadioGroupNamedByItsLabel {
  label: string;
  labelHidden?: boolean;
  labelledBy?: never;
}

interface RadioGroupNamedByAnotherElement {
  labelledBy: string;
  label?: never;
  labelHidden?: never;
}

export type RadioGroupProps = (RadioGroupNamedByItsLabel | RadioGroupNamedByAnotherElement) & {
  value: string | null;
  onValueChange: (value: string) => void;
  children: ReactNode;
  disabled?: boolean;
  className?: string;
  optionsClassName?: string;
};

export function RadioGroup({
  label,
  labelHidden = false,
  labelledBy,
  value,
  onValueChange,
  children,
  disabled = false,
  className,
  optionsClassName = 'flex flex-col gap-2',
}: RadioGroupProps) {
  const bodyText = useBodyText();
  const labelId = useId();
  return (
    <div className={cx('flex flex-col gap-2', className)}>
      {labelledBy === undefined ? (
        <span
          id={labelId}
          className={labelHidden ? 'sr-only' : cx('font-medium text-ink', bodyText)}
        >
          {label}
        </span>
      ) : null}
      <RadixRadioGroup.Root
        aria-labelledby={labelledBy ?? labelId}
        value={value ?? ''}
        onValueChange={onValueChange}
        disabled={disabled}
        className={optionsClassName}
      >
        {children}
      </RadixRadioGroup.Root>
    </div>
  );
}

export interface RadioOptionProps {
  value: string;
  label: string;
  tag?: string;
  description?: string;
  descriptionClamped?: boolean;
  children?: ReactNode;
}

export function RadioOption({
  value,
  label,
  tag,
  description,
  descriptionClamped = false,
  children,
}: RadioOptionProps) {
  const itemId = useId();
  const descriptionId = useId();
  const item = useRef<HTMLButtonElement>(null);
  const describedBy = description ? { 'aria-describedby': descriptionId } : {};
  return (
    <div className="flex flex-col gap-0.5">
      <OptionBody
        controlId={itemId}
        label={label}
        tag={tag}
        description={description}
        descriptionId={descriptionId}
        descriptionClamped={descriptionClamped}
        onChooseOutsideTheLabel={() => {
          item.current?.click();
        }}
        control={
          <RadixRadioGroup.Item
            ref={item}
            id={itemId}
            value={value}
            {...describedBy}
            className={cx(
              'inline-flex size-5 shrink-0 items-center justify-center rounded-full border border-line-strong',
              'bg-surface disabled:cursor-not-allowed disabled:opacity-60 data-[state=checked]:border-accent',
              FOCUS_RING,
            )}
          >
            <RadixRadioGroup.Indicator className="size-2.5 rounded-full bg-accent" />
          </RadixRadioGroup.Item>
        }
      />
      {children}
    </div>
  );
}
