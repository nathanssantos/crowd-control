import { Slot } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cx } from '../cx.ts';
import { FOCUS_RING, TOUCH_TARGET } from '../focusRing.ts';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md';

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'border-transparent bg-accent text-accent-contrast hover:bg-accent-hover active:bg-accent-hover',
  secondary: 'border-line-strong bg-surface text-ink hover:bg-raised active:bg-line',
  ghost: 'border-transparent bg-transparent text-ink hover:bg-raised active:bg-line',
  danger:
    'border-transparent bg-danger text-danger-contrast hover:bg-danger-hover active:bg-danger-hover',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-8 gap-1.5 px-2.5 text-dense',
  md: 'min-h-9 gap-2 px-3.5 text-sm',
};

export interface ButtonProps extends ComponentProps<'button'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  asChild?: boolean;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  asChild = false,
  className,
  type,
  ...rest
}: ButtonProps) {
  const classes = cx(
    'inline-flex shrink-0 items-center justify-center rounded-md border font-medium',
    'transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-60',
    FOCUS_RING,
    TOUCH_TARGET,
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
    className,
  );
  if (asChild) return <Slot.Root className={classes} {...rest} />;
  return <button type={type ?? 'button'} className={classes} {...rest} />;
}
