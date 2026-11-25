import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Kanban, type KanbanCard, type KanbanProps } from './Kanban.tsx';

const COLUMN_WIDTH = 100;
const COLUMNS = [
  { id: 'todo', name: 'To do' },
  { id: 'doing', name: 'Doing' },
  { id: 'done', name: 'Done', note: 'The panel does not move here.' },
];

function card(id: string, columnId: string, movable = true): KanbanCard {
  return { id, columnId, label: `Card ${id}`, movable, content: <span>{`Content of ${id}`}</span> };
}

const words: KanbanProps['words'] = {
  pickedUp: (name) => `picked up ${name}`,
  over: (name, column) => `${name} over ${column}`,
  notHere: (name, column) => `${name} not to ${column}`,
  dropped: (name, column) => `${name} to ${column}`,
  cancelled: (name) => `${name} stays`,
};

function renderBoard(cards: KanbanCard[]) {
  const onDropCard = vi.fn<KanbanProps['onDropCard']>();
  render(
    <Kanban
      columns={COLUMNS}
      cards={cards}
      accepts={(_card, column) => column === 'doing'}
      onDropCard={onDropCard}
      words={words}
    />,
  );
  return { onDropCard };
}

function columnIndexOf(element: Element): number {
  return COLUMNS.findIndex((column) => element.querySelector(`ul[aria-label="${column.name}"]`));
}

function middleOf(columnName: string): { clientX: number; clientY: number } {
  const index = COLUMNS.findIndex((column) => column.name === columnName);
  return { clientX: index * COLUMN_WIDTH + COLUMN_WIDTH / 2, clientY: 10 };
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

async function drag(content: string, toColumn: string): Promise<void> {
  const grabbed = screen.getByText(content);
  fireEvent.mouseDown(grabbed, { button: 0, clientX: 5, clientY: 5 });
  fireEvent.mouseMove(document, { clientX: 20, clientY: 10 });
  await settle();
  fireEvent.mouseMove(document, middleOf(toColumn));
  await settle();
}

async function drop(): Promise<void> {
  fireEvent.mouseUp(document);
  await settle();
}

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const isColumn = this.querySelector(':scope > ul') !== null;
    const index = isColumn ? columnIndexOf(this) : 0;
    return new DOMRect(index * COLUMN_WIDTH, 0, isColumn ? COLUMN_WIDTH : 40, 200);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a board of cards', () => {
  it('has one named list per column, with its cards, its count and its note', () => {
    renderBoard([card('a', 'todo'), card('b', 'todo'), card('c', 'doing')]);
    expect(
      within(screen.getByRole('list', { name: 'To do' })).getAllByRole('listitem'),
    ).toHaveLength(2);
    expect(screen.getByRole('list', { name: 'To do' }).parentElement).toHaveTextContent(/^To do2/);
    expect(screen.getByRole('list', { name: 'Done' }).parentElement).toHaveTextContent(
      'The panel does not move here.',
    );
  });

  it('a card dropped on a column that accepts it asks for that move', async () => {
    const { onDropCard } = renderBoard([card('a', 'todo')]);
    await drag('Content of a', 'Doing');
    expect(screen.getByText('Card a over Doing')).toBeInTheDocument();
    await drop();
    expect(onDropCard).toHaveBeenCalledExactlyOnceWith('a', 'doing');
  });

  it('a card dropped on a column that does not accept it stays, and it is said', async () => {
    const { onDropCard } = renderBoard([card('a', 'todo')]);
    await drag('Content of a', 'Done');
    expect(screen.getByText('Card a not to Done')).toBeInTheDocument();
    await drop();
    expect(onDropCard).not.toHaveBeenCalled();
    expect(screen.getByText('Card a stays')).toBeInTheDocument();
  });

  it('a card that may not move is not picked up', async () => {
    const { onDropCard } = renderBoard([card('a', 'todo', false)]);
    await drag('Content of a', 'Doing');
    await drop();
    expect(onDropCard).not.toHaveBeenCalled();
  });

  it('while it is dragged, the copy that follows the pointer is out of the reading of the screen', async () => {
    renderBoard([card('a', 'todo')]);
    await drag('Content of a', 'Doing');
    const copies = screen.getAllByText('Content of a');
    expect(copies).toHaveLength(2);
    expect(copies.filter((copy) => copy.closest('[inert]') !== null)).toHaveLength(1);
    await drop();
    expect(screen.getAllByText('Content of a')).toHaveLength(1);
  });

  it('a click that does not travel is a click, not a drag', async () => {
    const { onDropCard } = renderBoard([card('a', 'todo')]);
    const grabbed = screen.getByText('Content of a');
    fireEvent.mouseDown(grabbed, { button: 0, clientX: 5, clientY: 5 });
    fireEvent.mouseMove(document, { clientX: 7, clientY: 6 });
    await settle();
    expect(screen.getAllByText('Content of a')).toHaveLength(1);
    await drop();
    expect(onDropCard).not.toHaveBeenCalled();
  });
});
