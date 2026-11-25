import { Slot } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cx } from '../cx.ts';
import { FOCUS_RING } from '../focusRing.ts';

export interface TextLinkProps extends ComponentProps<'a'> {
  asChild?: boolean;
}

export function TextLink({ asChild = false, className, ...rest }: TextLinkProps) {
  const Component = asChild ? Slot.Root : 'a';
  return (
    <Component
      className={cx(
        'inline-flex items-center gap-1 rounded-sm font-medium text-accent-ink underline decoration-accent-ink/40 underline-offset-2',
        'transition-colors duration-150 hover:decoration-accent-ink',
        FOCUS_RING,
        className,
      )}
      {...rest}
    />
  );
}
