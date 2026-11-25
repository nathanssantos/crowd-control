import {
  type Announcements,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { type ReactNode, useState } from 'react';
import { cx } from '../cx.ts';

const MOUSE_START_PIXELS = 6;
const TOUCH_START_MS = 250;
const TOUCH_TOLERANCE_PIXELS = 8;

export interface KanbanColumn {
  id: string;
  name: string;
  note?: string;
}

export interface KanbanCard {
  id: string;
  columnId: string;
  label: string;
  movable: boolean;
  content: ReactNode;
}

export interface KanbanWords {
  pickedUp: (card: string) => string;
  over: (card: string, column: string) => string;
  notHere: (card: string, column: string) => string;
  dropped: (card: string, column: string) => string;
  cancelled: (card: string) => string;
}

export interface KanbanProps {
  columns: KanbanColumn[];
  cards: KanbanCard[];
  accepts: (cardId: string, columnId: string) => boolean;
  onDropCard: (cardId: string, columnId: string) => void;
  words: KanbanWords;
}

const CARD_CLASSES = 'flex flex-col gap-1.5 rounded-md border border-line bg-canvas p-2.5';

function Card({ card, dragging }: { card: KanbanCard; dragging: boolean }) {
  const { setNodeRef, listeners } = useDraggable({ id: card.id, disabled: !card.movable });
  return (
    <li
      ref={setNodeRef}
      {...listeners}
      className={cx(
        CARD_CLASSES,
        card.movable && 'cursor-grab touch-manipulation',
        dragging && 'opacity-40',
      )}
    >
      {card.content}
    </li>
  );
}

interface ColumnProps {
  column: KanbanColumn;
  cards: KanbanCard[];
  draggedId: string | null;
  accepts: boolean;
}

function Column({ column, cards, draggedId, accepts }: ColumnProps) {
  const { setNodeRef, isOver } = useDroppable({ id: column.id });
  const beingOffered = draggedId !== null && accepts;
  const outOfReach = draggedId !== null && !accepts;
  return (
    <div
      ref={setNodeRef}
      className={cx(
        'flex shrink-0 flex-col gap-2 rounded-lg p-2 transition-opacity duration-150',
        cards.length === 0 ? 'w-board-column-empty' : 'w-board-column',
        beingOffered && isOver ? 'bg-accent-soft' : 'bg-surface',
        beingOffered && 'ring-accent ring-inset',
        beingOffered && (isOver ? 'ring-2' : 'ring-1'),
        outOfReach && 'opacity-50',
      )}
    >
      <p className="flex items-baseline justify-between gap-2 px-1 text-xs font-semibold tracking-label text-ink-muted uppercase">
        <span className="min-w-0 wrap-break-word">{column.name}</span>
        <span className="tabular-nums">{cards.length}</span>
      </p>
      <ul aria-label={column.name} className="flex min-h-8 flex-col gap-2">
        {cards.map((card) => (
          <Card key={card.id} card={card} dragging={card.id === draggedId} />
        ))}
      </ul>
      {column.note === undefined ? null : (
        <p className="mt-auto px-1 text-xs text-pretty text-ink-muted">{column.note}</p>
      )}
    </div>
  );
}

export function Kanban({ columns, cards, accepts, onDropCard, words }: KanbanProps) {
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: MOUSE_START_PIXELS } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: TOUCH_START_MS, tolerance: TOUCH_TOLERANCE_PIXELS },
    }),
  );
  const dragged = cards.find((card) => card.id === draggedId) ?? null;
  const cardName = (id: unknown) => cards.find((card) => card.id === id)?.label ?? String(id);
  const columnName = (id: unknown) =>
    columns.find((column) => column.id === id)?.name ?? String(id);

  const announcements: Announcements = {
    onDragStart: ({ active }) => words.pickedUp(cardName(active.id)),
    onDragOver: ({ active, over }) => {
      if (over === null) return undefined;
      const say = accepts(String(active.id), String(over.id)) ? words.over : words.notHere;
      return say(cardName(active.id), columnName(over.id));
    },
    onDragEnd: ({ active, over }) =>
      over !== null && accepts(String(active.id), String(over.id))
        ? words.dropped(cardName(active.id), columnName(over.id))
        : words.cancelled(cardName(active.id)),
    onDragCancel: ({ active }) => words.cancelled(cardName(active.id)),
  };

  const drop = ({ active, over }: DragEndEvent) => {
    setDraggedId(null);
    if (over === null || !accepts(String(active.id), String(over.id))) return;
    onDropCard(String(active.id), String(over.id));
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      accessibility={{ announcements, screenReaderInstructions: { draggable: '' } }}
      onDragStart={({ active }) => {
        setDraggedId(String(active.id));
      }}
      onDragEnd={drop}
      onDragCancel={() => {
        setDraggedId(null);
      }}
    >
      <div className="relative overflow-x-auto pb-2">
        <div className="flex min-w-max gap-3">
          {columns.map((column) => (
            <Column
              key={column.id}
              column={column}
              cards={cards.filter((card) => card.columnId === column.id)}
              draggedId={draggedId}
              accepts={draggedId !== null && accepts(draggedId, column.id)}
            />
          ))}
        </div>
      </div>
      <DragOverlay dropAnimation={null}>
        {dragged === null ? null : (
          <div inert className={cx(CARD_CLASSES, 'cursor-grabbing shadow-lg')}>
            {dragged.content}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
