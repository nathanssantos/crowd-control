import { ChevronIcon } from '../icons.ts';
import { Collapsible as RadixCollapsible } from 'radix-ui';
import type { ReactNode } from 'react';
import { cx } from '../cx.ts';
import { FOCUS_RING } from '../focusRing.ts';

export interface CollapsibleProps {
  summary: ReactNode;
  children: ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  triggerClassName?: string;
  contentClassName?: string;
}

export function Collapsible({
  summary,
  children,
  open,
  defaultOpen,
  onOpenChange,
  className,
  triggerClassName,
  contentClassName,
}: CollapsibleProps) {
  const openState = {
    ...(open === undefined ? {} : { open }),
    ...(defaultOpen === undefined ? {} : { defaultOpen }),
    ...(onOpenChange === undefined ? {} : { onOpenChange }),
  };
  return (
    <RadixCollapsible.Root {...openState} className={className}>
      <RadixCollapsible.Trigger
        className={cx(
          'group flex w-full min-w-0 items-center gap-2 rounded-sm text-left',
          FOCUS_RING,
          triggerClassName,
        )}
      >
        <ChevronIcon className="text-ink-muted transition-transform duration-150 group-data-[state=open]:rotate-90" />
        {summary}
      </RadixCollapsible.Trigger>
      <RadixCollapsible.Content
        className={cx(
          'overflow-hidden motion-safe:data-[state=closed]:animate-collapse motion-safe:data-[state=open]:animate-expand',
          contentClassName,
        )}
      >
        {children}
      </RadixCollapsible.Content>
    </RadixCollapsible.Root>
  );
}
