import { Popover as RadixPopover } from 'radix-ui';
import type { ReactNode } from 'react';
import { cx } from '../cx.ts';
import { GUIDE_LAYER_ATTRIBUTE } from '../focusRing.ts';

export interface PopoverProps {
  trigger: ReactNode;
  title: string;
  children: ReactNode;
  align?: 'start' | 'center' | 'end';
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}

export function Popover({
  trigger,
  title,
  children,
  align = 'end',
  open,
  onOpenChange,
  className,
}: PopoverProps) {
  return (
    <RadixPopover.Root
      {...(open === undefined ? {} : { open })}
      {...(onOpenChange === undefined ? {} : { onOpenChange })}
    >
      <RadixPopover.Trigger asChild>{trigger}</RadixPopover.Trigger>
      <RadixPopover.Portal>
        <RadixPopover.Content
          align={align}
          sideOffset={6}
          collisionPadding={8}
          aria-label={title}
          onInteractOutside={(event) => {
            const { target } = event;
            if (target instanceof Element && target.closest(`[${GUIDE_LAYER_ATTRIBUTE}]`)) {
              event.preventDefault();
            }
          }}
          className={cx(
            'z-50 flex max-h-(--radix-popover-content-available-height) w-96 flex-col gap-4 overflow-y-auto',
            'max-w-(--radix-popover-content-available-width) rounded-lg border border-line bg-overlay p-4',
            'text-ink shadow-lg focus:outline-none motion-safe:animate-fade-in',
            className,
          )}
        >
          <h2 className="text-base font-semibold tracking-title">{title}</h2>
          {children}
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
}
