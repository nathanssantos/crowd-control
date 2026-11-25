import { Slot } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cx } from '../cx.ts';

export interface CardProps extends ComponentProps<'div'> {
  asChild?: boolean;
}

export function Card({ asChild = false, className, ...rest }: CardProps) {
  const Component = asChild ? Slot.Root : 'div';
  return (
    <Component className={cx('rounded-lg border border-line bg-surface', className)} {...rest} />
  );
}

export function CardHeader({ className, ...rest }: ComponentProps<'div'>) {
  return <div className={cx('flex items-start gap-3 px-4 pt-4', className)} {...rest} />;
}

export interface CardTitleProps extends ComponentProps<'h3'> {
  asChild?: boolean;
}

export function CardTitle({ asChild = false, className, ...rest }: CardTitleProps) {
  const Component = asChild ? Slot.Root : 'h3';
  return (
    <Component
      className={cx('text-base font-semibold tracking-title text-balance text-ink', className)}
      {...rest}
    />
  );
}

export function CardBody({ className, ...rest }: ComponentProps<'div'>) {
  return <div className={cx('flex flex-col gap-3 p-4', className)} {...rest} />;
}

export function CardFooter({ className, ...rest }: ComponentProps<'div'>) {
  return (
    <div
      className={cx('flex flex-wrap items-center gap-2 border-t border-line px-4 py-3', className)}
      {...rest}
    />
  );
}
