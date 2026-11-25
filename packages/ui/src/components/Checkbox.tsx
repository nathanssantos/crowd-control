import { CheckIcon } from '../icons.ts';
import { Checkbox as RadixCheckbox } from 'radix-ui';
import { type ReactNode, useId, useRef } from 'react';
import { cx } from '../cx.ts';
import { FOCUS_RING } from '../focusRing.ts';
import { OptionBody } from './OptionBody.tsx';

export interface CheckboxProps {
  label: string;
  tag?: string;
  description?: string;
  descriptionClamped?: boolean;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  children?: ReactNode;
}

export function Checkbox({
  label,
  tag,
  description,
  descriptionClamped = false,
  checked,
  onCheckedChange,
  disabled = false,
  children,
}: CheckboxProps) {
  const boxId = useId();
  const descriptionId = useId();
  const box = useRef<HTMLButtonElement>(null);
  const describedBy = description ? { 'aria-describedby': descriptionId } : {};
  return (
    <div className="flex flex-col gap-0.5">
      <OptionBody
        controlId={boxId}
        label={label}
        tag={tag}
        description={description}
        descriptionId={descriptionId}
        descriptionClamped={descriptionClamped}
        onChooseOutsideTheLabel={() => {
          box.current?.click();
        }}
        control={
          <RadixCheckbox.Root
            ref={box}
            id={boxId}
            checked={checked}
            onCheckedChange={(state) => {
              onCheckedChange(state === true);
            }}
            disabled={disabled}
            {...describedBy}
            className={cx(
              'inline-flex size-5 shrink-0 items-center justify-center rounded-sm border border-line-strong',
              'bg-surface disabled:cursor-not-allowed disabled:opacity-60',
              'data-[state=checked]:border-accent data-[state=checked]:bg-accent data-[state=checked]:text-accent-contrast',
              FOCUS_RING,
            )}
          >
            <RadixCheckbox.Indicator className="inline-flex">
              <CheckIcon size="small" />
            </RadixCheckbox.Indicator>
          </RadixCheckbox.Root>
        }
      />
      {children}
    </div>
  );
}
