import { ScrollArea as RadixScrollArea } from 'radix-ui';
import type { ReactNode } from 'react';
import { cx } from '../cx.ts';
import { FOCUS_RING } from '../focusRing.ts';

const SCROLLBAR_CLASSES = 'flex touch-none p-0.5 select-none';

export interface ScrollAreaProps {
  label: string;
  children: ReactNode;
  className?: string;
  viewportClassName?: string;
}

export function ScrollArea({ label, children, className, viewportClassName }: ScrollAreaProps) {
  return (
    <RadixScrollArea.Root className={cx('overflow-hidden', className)}>
      <RadixScrollArea.Viewport
        tabIndex={0}
        role="group"
        aria-label={label}
        className={cx('size-full rounded-[inherit] [&>div]:block!', FOCUS_RING, viewportClassName)}
      >
        {children}
      </RadixScrollArea.Viewport>
      <RadixScrollArea.Scrollbar orientation="vertical" className={cx(SCROLLBAR_CLASSES, 'w-2.5')}>
        <RadixScrollArea.Thumb className="relative flex-1 rounded-full bg-line-strong" />
      </RadixScrollArea.Scrollbar>
      <RadixScrollArea.Scrollbar
        orientation="horizontal"
        className={cx(SCROLLBAR_CLASSES, 'h-2.5 flex-col')}
      >
        <RadixScrollArea.Thumb className="relative flex-1 rounded-full bg-line-strong" />
      </RadixScrollArea.Scrollbar>
      <RadixScrollArea.Corner />
    </RadixScrollArea.Root>
  );
}
