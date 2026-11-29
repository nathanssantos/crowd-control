import type { ComponentProps, ReactNode } from 'react';
import { CONTROL_SQUARES, type ControlSize, TOUCH_SQUARE } from '../controlSize.ts';
import { cx } from '../cx.ts';
import { FOCUS_RING } from '../focusRing.ts';
import { IconScope } from '../icons.ts';
import { Tooltip } from './Tooltip.tsx';

export type IconButtonVariant = 'ghost' | 'outline';
export type IconButtonSize = ControlSize;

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
  touchSquare?: boolean;
}

export function IconButton({
  label,
  children,
  variant = 'ghost',
  size = 'md',
  tooltip = true,
  touchSquare = true,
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
        CONTROL_SQUARES[size],
        touchSquare && TOUCH_SQUARE,
        className,
      )}
      {...rest}
    >
      <IconScope selected={rest['aria-pressed'] === true}>{children}</IconScope>
    </button>
  );
  if (tooltip === false) return button;
  return <Tooltip content={tooltip === true ? label : tooltip}>{button}</Tooltip>;
}
