import type { WorkItem, WorkSnapshot } from '@crowd-control/protocol';
import { Badge, IconButton, NewRequestIcon, OutsideLinkIcon, TextLink } from '@crowd-control/ui';
import { formatRelativeTime } from '../../lib/format.ts';
import { isExternalHref } from '../../lib/links.ts';
import { messages } from '../../messages.ts';
import { boardColumns, inBoardOrder } from './workViews.ts';

interface AskProps {
  item: WorkItem;
  onAsk: (item: WorkItem) => void;
}

function AskButton({ item, onAsk }: AskProps) {
  return (
    <IconButton
      label={messages.work.ask(item.key)}
      variant="outline"
      size="sm"
      className="max-shell:size-11"
      onClick={() => {
        onAsk(item);
      }}
    >
      <NewRequestIcon />
    </IconButton>
  );
}

function ItemKey({ item }: { item: WorkItem }) {
  if (item.url === null || !isExternalHref(item.url)) {
    return <span className="font-mono text-xs font-medium">{item.key}</span>;
  }
  return (
    <TextLink
      href={item.url}
      target="_blank"
      rel="noopener noreferrer"
      className="font-mono text-xs font-medium"
    >
      {item.key}
      <OutsideLinkIcon size="small" />
    </TextLink>
  );
}

function ItemFacts({ item }: { item: WorkItem }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
      {item.parentKey === null ? null : (
        <span className="font-mono">{messages.work.parent(item.parentKey)}</span>
      )}
      {item.pendingSubtasks > 0 ? (
        <span className="tabular-nums">{messages.work.pendingSubtasks(item.pendingSubtasks)}</span>
      ) : null}
      {item.hasDescription === false ? <span>{messages.work.noDescription}</span> : null}
      {item.queue === 'todo' ? <Badge tone="accent">{messages.work.queued}</Badge> : null}
    </span>
  );
}

export interface WorkItemsProps {
  snapshot: WorkSnapshot;
  projectName: string;
  now: number;
  onAsk: (item: WorkItem) => void;
}

export function WorkBoard({ snapshot, onAsk }: WorkItemsProps) {
  return (
    <div className="relative overflow-x-auto pb-2">
      <div className="flex min-w-max gap-3">
        {boardColumns(snapshot).map((column) => (
          <div
            key={column.name}
            className="flex w-board-column shrink-0 flex-col gap-2 rounded-lg bg-surface p-2"
          >
            <p className="flex items-baseline justify-between gap-2 px-1 text-xs font-semibold tracking-label text-ink-muted uppercase">
              <span className="min-w-0 truncate">{column.name}</span>
              <span className="tabular-nums">{column.items.length}</span>
            </p>
            <ul aria-label={column.name} className="flex min-h-8 flex-col gap-2">
              {column.items.map((item) => (
                <li
                  key={item.key}
                  className="flex flex-col gap-1.5 rounded-md border border-line bg-canvas p-2.5"
                >
                  <span className="flex items-start justify-between gap-2">
                    <ItemKey item={item} />
                    <AskButton item={item} onAsk={onAsk} />
                  </span>
                  <span className="text-dense font-medium wrap-break-word">{item.title}</span>
                  <ItemFacts item={item} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

export function WorkTable({ snapshot, projectName, now, onAsk }: WorkItemsProps) {
  return (
    <div className="relative overflow-x-auto rounded-lg border border-line bg-surface">
      <table aria-label={messages.work.table(projectName)} className="w-full text-left text-dense">
        <thead>
          <tr className="border-b border-line text-xs text-ink-muted">
            <th scope="col" className="px-3 py-2 font-medium">
              {messages.work.columnKey}
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              {messages.work.columnTitle}
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              {messages.work.columnStatus}
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              {messages.work.columnUpdated}
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              <span className="sr-only">{messages.work.columnAction}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {inBoardOrder(snapshot).map((item) => (
            <tr key={item.key} className="border-b border-line align-top last:border-b-0">
              <td className="px-3 py-2 whitespace-nowrap">
                <ItemKey item={item} />
              </td>
              <td className="px-3 py-2">
                <span className="flex min-w-48 flex-col gap-1">
                  <span className="font-medium wrap-break-word">{item.title}</span>
                  <ItemFacts item={item} />
                </span>
              </td>
              <td className="px-3 py-2 whitespace-nowrap">{item.status}</td>
              <td className="px-3 py-2 whitespace-nowrap text-ink-muted tabular-nums">
                {item.updatedOn === null
                  ? null
                  : (formatRelativeTime(item.updatedOn, now) ?? item.updatedOn)}
              </td>
              <td className="px-3 py-2 text-right">
                <AskButton item={item} onAsk={onAsk} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
