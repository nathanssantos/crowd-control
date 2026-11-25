import { Button, Collapsible } from '@crowd-control/ui';
import { messages } from '../../messages.ts';
import { useWaitingItem } from './useWaitingItem.ts';

const words = messages.pendings;

export interface ResolvedItem {
  key: string;
  reference: string | null;
  title: string | null;
}

interface ResolvedRowProps {
  item: ResolvedItem;
  onRestored: () => void;
}

function ResolvedRow({ item, onRestored }: ResolvedRowProps) {
  const restoration = useWaitingItem('restore', item.key, onRestored);
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1">
      <span className="flex min-w-0 flex-1 basis-48 flex-wrap items-baseline gap-x-2 text-dense text-ink-muted">
        {item.reference === null ? null : (
          <span className="font-mono text-xs">{item.reference}</span>
        )}
        {item.title === null ? null : <span className="min-w-0 wrap-break-word">{item.title}</span>}
      </span>
      <Button
        size="sm"
        variant="ghost"
        aria-label={words.restoreNamed(item.reference ?? item.title ?? item.key)}
        disabled={restoration.changing}
        onClick={restoration.start}
      >
        {words.restore}
      </Button>
      {restoration.failed ? (
        <span role="alert" className="basis-full text-xs text-danger-ink">
          {words.restoreFailed}
        </span>
      ) : null}
    </li>
  );
}

export interface ResolvedItemsProps {
  items: ResolvedItem[];
  onRestored: () => void;
}

export function ResolvedItems({ items, onRestored }: ResolvedItemsProps) {
  if (items.length === 0) return null;
  return (
    <Collapsible
      triggerClassName="min-h-8 text-xs text-ink-muted tabular-nums max-shell:min-h-11"
      contentClassName="pl-6"
      summary={words.resolvedCount(items.length)}
    >
      <ul className="flex flex-col divide-y divide-line">
        {items.map((item) => (
          <ResolvedRow key={item.key} item={item} onRestored={onRestored} />
        ))}
      </ul>
    </Collapsible>
  );
}
