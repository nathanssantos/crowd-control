import { Tabs as RadixTabs } from 'radix-ui';
import { createContext, type ReactNode, useContext } from 'react';
import { cx } from '../cx.ts';
import { FOCUS_RING } from '../focusRing.ts';
import { IconScope } from '../icons.ts';

const INSET_FOCUS_RING =
  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus';

const SelectedTabContext = createContext<string | null>(null);

export interface TabsProps {
  value: string;
  onValueChange: (value: string) => void;
  children: ReactNode;
  className?: string;
}

export function Tabs({ value, onValueChange, children, className }: TabsProps) {
  return (
    <RadixTabs.Root
      value={value}
      onValueChange={onValueChange}
      className={cx('flex min-h-0 flex-col', className)}
    >
      <SelectedTabContext value={value}>{children}</SelectedTabContext>
    </RadixTabs.Root>
  );
}

export interface TabListProps {
  label: string;
  children: ReactNode;
}

export function TabList({ label, children }: TabListProps) {
  return (
    <RadixTabs.List
      aria-label={label}
      className="flex shrink-0 gap-1 overflow-x-auto border-b border-line px-2"
    >
      {children}
    </RadixTabs.List>
  );
}

export interface TabProps {
  value: string;
  children: ReactNode;
  tourTarget?: string;
}

export function Tab({ value, children, tourTarget }: TabProps) {
  const selected = useContext(SelectedTabContext) === value;
  return (
    <RadixTabs.Trigger
      value={value}
      {...(tourTarget === undefined ? {} : { 'data-tour': tourTarget })}
      className={cx(
        '-mb-px inline-flex min-h-10 shrink-0 items-center gap-1.5 border-b-2 border-transparent px-2 text-dense max-shell:min-h-11',
        'font-medium text-ink-muted transition-colors duration-150 hover:text-ink',
        'data-[state=active]:border-accent data-[state=active]:text-ink',
        INSET_FOCUS_RING,
      )}
    >
      <IconScope selected={selected}>{children}</IconScope>
    </RadixTabs.Trigger>
  );
}

export interface TabPanelProps {
  value: string;
  children: ReactNode;
  flush?: boolean;
  keepMounted?: boolean;
  className?: string;
}

export function TabPanel({
  value,
  children,
  flush = false,
  keepMounted = false,
  className,
}: TabPanelProps) {
  return (
    <RadixTabs.Content
      value={value}
      {...(keepMounted ? { forceMount: true } : {})}
      className={cx(
        'relative min-h-0 flex-1',
        flush
          ? 'flex flex-col overflow-hidden data-[state=inactive]:hidden'
          : 'overflow-y-auto p-4 data-[state=inactive]:hidden',
        FOCUS_RING,
        className,
      )}
    >
      {children}
    </RadixTabs.Content>
  );
}
