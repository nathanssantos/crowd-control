import { type ComponentProps, useId } from 'react';
import { CONTROL_HEIGHTS, TOUCH_TARGET } from '../controlSize.ts';
import { cx } from '../cx.ts';
import { FOCUS_RING } from '../focusRing.ts';

export interface TextFieldProps extends Omit<ComponentProps<'input'>, 'id' | 'type'> {
  label: string;
  labelHidden?: boolean;
  hint?: string;
  search?: boolean;
  secret?: boolean;
}

const SECRET_INPUT = {
  autoComplete: 'off',
  autoCapitalize: 'off',
  spellCheck: false,
  'data-1p-ignore': '',
  'data-lpignore': 'true',
} as const;

export function TextField({
  label,
  labelHidden = false,
  hint,
  search = false,
  secret = false,
  className,
  ...rest
}: TextFieldProps) {
  const fieldId = useId();
  const hintId = useId();
  const describedBy = hint ? { 'aria-describedby': hintId } : {};
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={fieldId} className={labelHidden ? 'sr-only' : 'text-sm font-medium text-ink'}>
        {label}
      </label>
      <input
        id={fieldId}
        type={secret ? 'password' : search ? 'search' : 'text'}
        {...describedBy}
        className={cx(
          'w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-ink max-shell:text-base',
          'placeholder:text-ink-muted disabled:cursor-not-allowed disabled:opacity-60',
          '[&::-webkit-search-cancel-button]:appearance-none',
          FOCUS_RING,
          CONTROL_HEIGHTS.md,
          TOUCH_TARGET,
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
