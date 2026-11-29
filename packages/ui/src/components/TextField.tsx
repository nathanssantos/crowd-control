import { type ComponentProps, useId } from 'react';
import {
  CONTROL_HEIGHTS,
  type ControlSize,
  TOUCH_TARGETS,
  TOUCH_TEXT,
  type TouchGrowth,
} from '../controlSize.ts';
import { cx } from '../cx.ts';
import { FOCUS_RING } from '../focusRing.ts';
import { useBodyTextFor } from '../textScale.ts';
import { useTouchGrowth } from '../touchScope.ts';

const SIZE_CLASSES: Record<ControlSize, string> = {
  sm: 'px-2 text-dense',
  md: 'px-3',
};

const LABEL_CLASSES: Record<ControlSize, string> = {
  sm: 'text-xs text-ink-muted',
  md: 'font-medium text-ink',
};

export interface TextFieldProps extends Omit<ComponentProps<'input'>, 'id' | 'type' | 'size'> {
  label: string;
  labelHidden?: boolean;
  hint?: string;
  search?: boolean;
  secret?: boolean;
  size?: ControlSize;
  touch?: TouchGrowth;
}

const SECRET_INPUT = {
  autoComplete: 'off',
  autoCapitalize: 'off',
  spellCheck: false,
  'data-1p-ignore': '',
  'data-lpignore': 'true',
} as const;

function inputTypeOf({ secret, search }: { secret: boolean; search: boolean }): string {
  if (secret) return 'password';
  return search ? 'search' : 'text';
}

export function TextField({
  label,
  labelHidden = false,
  hint,
  search = false,
  secret = false,
  size = 'md',
  touch,
  className,
  ...rest
}: TextFieldProps) {
  const growth = useTouchGrowth(touch);
  const mediumText = useBodyTextFor(size);
  const labelClasses = labelHidden ? 'sr-only' : cx(LABEL_CLASSES[size], mediumText);
  const fieldId = useId();
  const hintId = useId();
  const describedBy = hint ? { 'aria-describedby': hintId } : {};
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={fieldId} className={labelClasses}>
        {label}
      </label>
      <input
        id={fieldId}
        type={inputTypeOf({ secret, search })}
        {...describedBy}
        className={cx(
          'w-full rounded-md border border-line-strong bg-surface text-ink',
          SIZE_CLASSES[size],
          mediumText,
          TOUCH_TEXT[growth],
          'placeholder:text-ink-muted disabled:cursor-not-allowed disabled:opacity-60',
          '[&::-webkit-search-cancel-button]:appearance-none',
          FOCUS_RING,
          CONTROL_HEIGHTS[size],
          TOUCH_TARGETS[growth],
          className,
        )}
        {...(secret ? SECRET_INPUT : {})}
        {...rest}
      />
      {hint ? (
        <span id={hintId} className="text-xs text-ink-muted">
          {hint}
        </span>
      ) : null}
    </div>
  );
}
