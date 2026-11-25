import { type ReactNode, useId } from 'react';
import { ResolvedItems, type ResolvedItem } from './ResolvedItems.tsx';

export interface WaitingGroupProps {
  name: string;
  resolved: ResolvedItem[];
  rows: (onResolved: () => void) => ReactNode[];
}

export function WaitingGroup({ name, resolved, rows }: WaitingGroupProps) {
  const headingId = useId();
  const keepTheFocusInTheGroup = () => {
    document.getElementById(headingId)?.focus();
  };
  const shown = rows(keepTheFocusInTheGroup);
  return (
    <div className="flex flex-col gap-2">
      <h3
        id={headingId}
        tabIndex={-1}
        className="rounded-sm text-xs font-semibold tracking-label text-ink-muted uppercase focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        {name}
      </h3>
      {shown.length === 0 ? null : <ul className="flex flex-col gap-2">{shown}</ul>}
      <ResolvedItems items={resolved} onRestored={keepTheFocusInTheGroup} />
    </div>
  );
}
