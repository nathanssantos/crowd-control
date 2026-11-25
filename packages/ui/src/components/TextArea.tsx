import { type ComponentProps, useId } from 'react';
import { cx } from '../cx.ts';
import { FOCUS_RING } from '../focusRing.ts';

export interface TextAreaProps extends Omit<ComponentProps<'textarea'>, 'id'> {
  label: string;
  labelHidden?: boolean;
  hint?: string;
}

export function TextArea({ label, labelHidden = false, hint, className, ...rest }: TextAreaProps) {
  const fieldId = useId();
  const hintId = useId();
  const describedBy = hint ? { 'aria-describedby': hintId } : {};
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={fieldId} className={labelHidden ? 'sr-only' : 'text-sm font-medium text-ink'}>
        {label}
      </label>
      <textarea
        id={fieldId}
        {...describedBy}
        className={cx(
          'w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-sm text-ink max-shell:text-base',
          'placeholder:text-ink-muted disabled:cursor-not-allowed disabled:opacity-60',
          FOCUS_RING,
          className,
        )}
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
