import type { FlowLayout } from '@crowd-control/core';

export const FLOW_NODE_WIDTH = 232;
export const FLOW_NODE_MIN_HEIGHT = 56;
const COLUMN_GAP = 56;
const ROW_GAP = 16;
const LANE_PADDING = 16;
const LANE_GUTTER = 16;
const COLUMN_STEP = FLOW_NODE_WIDTH + COLUMN_GAP;

export interface FlowBox {
  x: number;
  y: number;
  height: number;
}

export interface FlowLaneBox {
  lane: string | null;
  y: number;
  height: number;
  tinted: boolean;
}

export interface FlowGeometry {
  nodes: Record<string, FlowBox>;
  lanes: FlowLaneBox[];
  width: number;
  height: number;
}

export type FlowCardHeights = Readonly<Record<string, number>>;

export function flowGeometry(layout: FlowLayout, measured: FlowCardHeights = {}): FlowGeometry {
  const heightOf = (id: string) => Math.max(FLOW_NODE_MIN_HEIGHT, measured[id] ?? 0);
  const tallestOfRow = new Map<number, number>();
  for (const [id, position] of Object.entries(layout.positions)) {
    tallestOfRow.set(position.row, Math.max(tallestOfRow.get(position.row) ?? 0, heightOf(id)));
  }
  const rowHeight = (row: number) => tallestOfRow.get(row) ?? FLOW_NODE_MIN_HEIGHT;

  const lanes: FlowLaneBox[] = [];
  const topOfRow = new Map<number, number>();
  let y = 0;
  for (const [index, band] of layout.lanes.entries()) {
    let rowTop = y + LANE_PADDING;
    for (let row = band.firstRow; row < band.firstRow + band.rows; row += 1) {
      topOfRow.set(row, rowTop);
      rowTop += rowHeight(row) + ROW_GAP;
    }
    const height = band.rows === 0 ? LANE_PADDING * 2 : rowTop - ROW_GAP + LANE_PADDING - y;
    lanes.push({ lane: band.lane, y, height, tinted: index % 2 === 1 });
    y += height;
  }

  const nodes: Record<string, FlowBox> = {};
  for (const [id, position] of Object.entries(layout.positions)) {
    const height = heightOf(id);
    nodes[id] = {
      x: LANE_GUTTER + position.column * COLUMN_STEP,
      y: (topOfRow.get(position.row) ?? 0) + (rowHeight(position.row) - height) / 2,
      height,
    };
  }
  const columnsWidth =
    layout.columns === 0 ? 0 : layout.columns * COLUMN_STEP - COLUMN_GAP + LANE_PADDING;
  return { nodes, lanes, width: LANE_GUTTER + columnsWidth, height: y };
}

export function inLayoutOrder<Item extends { id: string }>(
  items: Item[],
  layout: FlowLayout,
): Item[] {
  const place = (item: Item) => layout.positions[item.id] ?? { column: 0, row: 0 };
  return [...items].sort(
    (a, b) => place(a).row - place(b).row || place(a).column - place(b).column,
  );
}

export function inReadingOrder<Item extends { id: string }>(
  items: Item[],
  layout: FlowLayout,
): Item[] {
  const place = (item: Item) => layout.positions[item.id] ?? { column: 0, row: 0 };
  const laneOf = (row: number) =>
    layout.lanes.findIndex((band) => row >= band.firstRow && row < band.firstRow + band.rows);
  return [...items].sort(
    (a, b) =>
      laneOf(place(a).row) - laneOf(place(b).row) ||
      place(a).column - place(b).column ||
      place(a).row - place(b).row,
  );
}

export interface FlowViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface FlowContainer {
  width: number;
  height: number;
}

export const FLOW_OPENING_VIEWPORT: FlowViewport = { x: 0, y: 0, zoom: 1 };

const REVEAL_MARGIN = 16;

function shiftToShow({ start, size, room }: { start: number; size: number; room: number }): number {
  if (start < REVEAL_MARGIN) return REVEAL_MARGIN - start;
  const overflow = start + size + REVEAL_MARGIN - room;
  return overflow > 0 ? -Math.min(overflow, start - REVEAL_MARGIN) : 0;
}

export function viewportShowing(
  node: FlowBox,
  { viewport, container }: { viewport: FlowViewport; container: FlowContainer },
): FlowViewport | null {
  const left = node.x * viewport.zoom + viewport.x;
  const top = node.y * viewport.zoom + viewport.y;
  const dx = shiftToShow({
    start: left,
    size: FLOW_NODE_WIDTH * viewport.zoom,
    room: container.width,
  });
  const dy = shiftToShow({ start: top, size: node.height * viewport.zoom, room: container.height });
  return dx === 0 && dy === 0 ? null : { ...viewport, x: viewport.x + dx, y: viewport.y + dy };
}
