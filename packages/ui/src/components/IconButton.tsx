import type { ComponentProps, ReactNode } from 'react';
import {
  ICON_BUTTON_SQUARES,
  type IconButtonSize,
  TOUCH_SQUARES,
  type TouchGrowth,
} from '../controlSize.ts';
import { cx } from '../cx.ts';
import { FOCUS_RING } from '../focusRing.ts';
import { IconScope } from '../icons.ts';
import { useTouchGrowth } from '../touchScope.ts';
import { Tooltip, type TooltipProps } from './Tooltip.tsx';

export type IconButtonVariant = 'ghost' | 'outline';
export type { IconButtonSize };

const VARIANT_CLASSES: Record<IconButtonVariant, string> = {
  ghost:
    'border-transparent bg-transparent hover:bg-raised active:bg-line [&:has([data-window-hover])]:bg-raised',
  outline:
    'border-line-strong bg-surface hover:bg-raised active:bg-line [&:has([data-window-hover])]:bg-raised',
};

export interface IconButtonProps extends Omit<ComponentProps<'button'>, 'aria-label' | 'children'> {
  label: string;
  children: ReactNode;
  variant?: IconButtonVariant;
  size?: IconButtonSize;
  tooltip?: boolean | string;
  tooltipOptions?: Pick<TooltipProps, 'side' | 'fitsWindow'>;
  touch?: TouchGrowth;
}

export function IconButton({
  label,
  children,
  variant = 'ghost',
  size = 'md',
  tooltip = true,
  tooltipOptions,
  touch,
  className,
  type,
  ...rest
}: IconButtonProps) {
  const button = (
    <button
      type={type ?? 'button'}
      aria-label={label}
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-md border text-ink',
        'transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-60',
        FOCUS_RING,
        VARIANT_CLASSES[variant],
        ICON_BUTTON_SQUARES[size],
        TOUCH_SQUARES[useTouchGrowth(touch)],
        className,
      )}
      {...rest}
    >
      <IconScope selected={rest['aria-pressed'] === true}>{children}</IconScope>
    </button>
  );
  if (tooltip === false) return button;
  return (
    <Tooltip content={tooltip === true ? label : tooltip} {...tooltipOptions}>
      {button}
    </Tooltip>
  );
}
