import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../cx.ts';
import { FOCUS_RING } from '../focusRing.ts';
import { IconScope } from '../icons.ts';
import { Tooltip } from './Tooltip.tsx';

export type IconButtonVariant = 'ghost' | 'outline';
export type IconButtonSize = 'sm' | 'md';

const VARIANT_CLASSES: Record<IconButtonVariant, string> = {
  ghost: 'border-transparent bg-transparent hover:bg-raised active:bg-line',
  outline: 'border-line-strong bg-surface hover:bg-raised active:bg-line',
};

const SIZE_CLASSES: Record<IconButtonSize, string> = {
  sm: 'size-7',
  md: 'size-9 max-shell:size-11 pointer-coarse:size-11',
};

export interface IconButtonProps extends Omit<ComponentProps<'button'>, 'aria-label' | 'children'> {
  label: string;
  children: ReactNode;
  variant?: IconButtonVariant;
  size?: IconButtonSize;
  tooltip?: boolean | string;
}

export function IconButton({
  label,
  children,
  variant = 'ghost',
  size = 'md',
  tooltip = true,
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
        SIZE_CLASSES[size],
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
