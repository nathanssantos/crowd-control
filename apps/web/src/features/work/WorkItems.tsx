import type { BoardRules, WorkItem, WorkSnapshot } from '@crowd-control/protocol';
import {
  Badge,
  cx,
  FOCUS_RING,
  IconButton,
  Kanban,
  type KanbanCard,
  OutsideLinkIcon,
  TextLink,
} from '@crowd-control/ui';
import { Link } from 'react-router';
import { formatRelativeTime } from '../../lib/format.ts';
import { isExternalHref } from '../../lib/links.ts';
import { useBreakpoint } from '../../lib/useBreakpoint.ts';
import { messages } from '../../messages.ts';
import { destinationsOf } from './boardRules.ts';
import { CardMenu } from './CardMenu.tsx';
import { ACTION_ICONS, type CardAction } from './workActions.ts';
import { boardColumns, inBoardOrder, workItemPath } from './workViews.ts';

export interface WorkItemsProps {
  projectId: string;
  projectName: string;
  snapshot: WorkSnapshot;
  rules: BoardRules | null;
  actions: CardAction[];
  now: number;
  onMove: (item: WorkItem, destination?: string) => void;
}

interface CardControlsProps extends Pick<
  WorkItemsProps,
  'projectId' | 'rules' | 'actions' | 'onMove'
> {
  item: WorkItem;
}

function CardControls({ projectId, item, rules, actions, onMove }: CardControlsProps) {
  const [first] = actions;
  const Icon = first === undefined ? null : ACTION_ICONS[first.icon];
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      {first === undefined || Icon === null ? null : (
        <IconButton
          label={messages.board.action(first.label, item.key)}
          variant="outline"
          size="sm"
          className="max-shell:size-11"
          onClick={() => {
            first.start(item);
          }}
        >
          <Icon />
        </IconButton>
      )}
      <CardMenu
        projectId={projectId}
        subject={item}
        actions={actions}
        destinations={destinationsOf(rules, item.status)}
        onMove={() => {
          onMove(item);
        }}
      />
    </span>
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

function ItemTitle({ projectId, item }: { projectId: string; item: WorkItem }) {
  return (
    <Link
      to={workItemPath(projectId, item.key)}
      draggable={false}
      className={cx('rounded-sm font-medium wrap-break-word hover:underline', FOCUS_RING)}
    >
      {item.title}
    </Link>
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

export function WorkBoard({ projectId, snapshot, rules, actions, onMove }: WorkItemsProps) {
  const columns = boardColumns(snapshot);
  const closedNote = (name: string) => {
    const closed = rules?.columns.find((column) => column.name === name)?.closed ?? null;
    return rules === null || rules.mover === 'none' || closed === null
      ? {}
      : { note: messages.board.closed[closed] };
  };
  const cards = columns.flatMap((column) =>
    column.items.map((item): KanbanCard => ({
      id: item.key,
      columnId: column.id,
      label: messages.board.card(item.key, item.title),
      movable: destinationsOf(rules, item.status).length > 0,
      content: (
        <>
          <span className="flex items-start justify-between gap-2">
            <ItemKey item={item} />
            <CardControls
              projectId={projectId}
              item={item}
              rules={rules}
              actions={actions}
              onMove={onMove}
            />
          </span>
          <span className="text-dense">
            <ItemTitle projectId={projectId} item={item} />
          </span>
          <ItemFacts item={item} />
        </>
      ),
    })),
  );
  const itemOf = (key: string) => snapshot.items.find((item) => item.key === key);
  return (
    <Kanban
      columns={columns.map(({ id, name }) => ({ id, name, ...closedNote(name) }))}
      cards={cards}
      accepts={(key, columnId) => {
        const item = itemOf(key);
        return item !== undefined && destinationsOf(rules, item.status).includes(columnId);
      }}
      onDropCard={(key, columnId) => {
        const item = itemOf(key);
        if (item !== undefined) onMove(item, columnId);
      }}
      words={messages.board.drag}
    />
  );
}

export function WorkTable({
  projectId,
  projectName,
  snapshot,
  rules,
  actions,
  now,
  onMove,
}: WorkItemsProps) {
  const roomForEveryColumn = useBreakpoint('md');
  return (
    <div className="relative overflow-x-auto rounded-lg border border-line bg-surface">
      <table aria-label={messages.work.table(projectName)} className="w-full text-left text-dense">
        <thead>
          <tr className="border-b border-line text-xs text-ink-muted">
            {roomForEveryColumn ? (
              <th scope="col" className="px-3 py-2 font-medium">
                {messages.work.columnKey}
              </th>
            ) : null}
            <th scope="col" className="px-3 py-2 font-medium">
              {messages.work.columnTitle}
            </th>
            {roomForEveryColumn ? (
              <>
                <th scope="col" className="px-3 py-2 font-medium">
                  {messages.work.columnStatus}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {messages.work.columnUpdated}
                </th>
              </>
            ) : null}
            <th scope="col" className="px-3 py-2 font-medium">
              <span className="sr-only">{messages.work.columnAction}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {inBoardOrder(snapshot).map((item) => (
            <tr key={item.key} className="border-b border-line align-top last:border-b-0">
              {roomForEveryColumn ? (
                <td className="px-3 py-2 whitespace-nowrap">
                  <ItemKey item={item} />
                </td>
              ) : null}
              <td className="px-3 py-2">
                <span className="flex flex-col gap-1 md:min-w-48">
                  {roomForEveryColumn ? null : (
                    <span className="flex flex-wrap items-center gap-2">
                      <ItemKey item={item} />
                      <Badge>{item.status}</Badge>
                    </span>
                  )}
                  <ItemTitle projectId={projectId} item={item} />
                  <ItemFacts item={item} />
                </span>
              </td>
              {roomForEveryColumn ? (
                <>
                  <td className="px-3 py-2 whitespace-nowrap">{item.status}</td>
                  <td className="px-3 py-2 whitespace-nowrap text-ink-muted tabular-nums">
                    {item.updatedOn === null
                      ? null
                      : (formatRelativeTime(item.updatedOn, now) ?? item.updatedOn)}
                  </td>
                </>
              ) : null}
              <td className="px-3 py-2 text-right">
                <CardControls
                  projectId={projectId}
                  item={item}
                  rules={rules}
                  actions={actions}
                  onMove={onMove}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
