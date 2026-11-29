import { Slot } from 'radix-ui';
import type { ComponentProps } from 'react';
import {
  BUTTON_HEIGHTS,
  type ButtonSizeName,
  TOUCH_TARGETS,
  type TouchGrowth,
} from '../controlSize.ts';
import { cx } from '../cx.ts';
import { FOCUS_RING } from '../focusRing.ts';
import { useBodyText } from '../textScale.ts';
import { useTouchGrowth } from '../touchScope.ts';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = ButtonSizeName;

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'border-transparent bg-accent text-accent-contrast hover:bg-accent-hover active:bg-accent-hover',
  secondary: 'border-line-strong bg-surface text-ink hover:bg-raised active:bg-line',
  ghost: 'border-transparent bg-transparent text-ink hover:bg-raised active:bg-line',
  danger:
    'border-transparent bg-danger text-danger-contrast hover:bg-danger-hover active:bg-danger-hover',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'gap-1.5 px-2.5 text-dense',
  md: 'gap-2 px-3.5',
  lg: 'gap-2 px-5 text-base',
};

export interface ButtonProps extends ComponentProps<'button'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  asChild?: boolean;
  touch?: TouchGrowth;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  asChild = false,
  touch,
  className,
  type,
  ...rest
}: ButtonProps) {
  const bodyText = useBodyText();
  const classes = cx(
    'inline-flex shrink-0 items-center justify-center rounded-md border font-medium',
    'transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-60',
    FOCUS_RING,
    TOUCH_TARGETS[useTouchGrowth(touch)],
    VARIANT_CLASSES[variant],
    BUTTON_HEIGHTS[size],
    SIZE_CLASSES[size],
    size === 'md' && bodyText,
    className,
  );
  if (asChild) return <Slot.Root className={classes} {...rest} />;
  return <button type={type ?? 'button'} className={classes} {...rest} />;
}
