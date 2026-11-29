import type { Flow } from '@crowd-control/protocol';

export interface FlowPosition {
  column: number;
  row: number;
}

export interface FlowLaneBand {
  lane: string | null;
  firstRow: number;
  rows: number;
}

export interface FlowLayout {
  positions: Record<string, FlowPosition>;
  lanes: FlowLaneBand[];
  columns: number;
  rows: number;
}

type FlowNodes = Flow['nodes'];

export function layoutFlow(flow: Flow, parentId: string | null = null): FlowLayout {
  const nodes = flow.nodes.filter((node) => node.parentId === parentId);
  const columnOf = columnsOf(nodes, predecessorsOf(flow, nodes));
  const { positions, lanes, rows } = placeInLanes(nodes, columnOf);
  return {
    positions,
    lanes,
    columns: nodes.length === 0 ? 0 : Math.max(...columnOf.values()) + 1,
    rows,
  };
}

function predecessorsOf(flow: Flow, nodes: FlowNodes): Map<string, string[]> {
  const shown = new Set(nodes.map((node) => node.id));
  const before = new Map<string, string[]>();
  for (const edge of flow.edges) {
    if (!shown.has(edge.from) || !shown.has(edge.to) || edge.from === edge.to) continue;
    before.set(edge.to, [...(before.get(edge.to) ?? []), edge.from]);
  }
  return before;
}

function columnsOf(nodes: FlowNodes, before: Map<string, string[]>): Map<string, number> {
  const columnOf = new Map<string, number>();
  const visiting = new Set<string>();
  function column(id: string): number {
    const known = columnOf.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) return -1;
    visiting.add(id);
    const deepest = Math.max(-1, ...(before.get(id) ?? []).map(column));
    visiting.delete(id);
    columnOf.set(id, deepest + 1);
    return deepest + 1;
  }
  for (const node of nodes) column(node.id);
  return columnOf;
}

function laneOrderOf(nodes: FlowNodes): (string | null)[] {
  const laneOrder: (string | null)[] = [];
  for (const node of nodes) {
    if (!laneOrder.includes(node.lane)) laneOrder.push(node.lane);
  }
  return laneOrder;
}

function placeInLanes(
  nodes: FlowNodes,
  columnOf: Map<string, number>,
): Pick<FlowLayout, 'positions' | 'lanes' | 'rows'> {
  const positions: Record<string, FlowPosition> = {};
  const lanes: FlowLaneBand[] = [];
  let firstRow = 0;
  for (const lane of laneOrderOf(nodes)) {
    const usedInColumn = new Map<number, number>();
    for (const node of nodes) {
      if (node.lane !== lane) continue;
      const nodeColumn = columnOf.get(node.id) ?? 0;
      const rowInLane = usedInColumn.get(nodeColumn) ?? 0;
      usedInColumn.set(nodeColumn, rowInLane + 1);
      positions[node.id] = { column: nodeColumn, row: firstRow + rowInLane };
    }
    const rows = Math.max(1, ...usedInColumn.values());
    lanes.push({ lane, firstRow, rows });
    firstRow += rows;
  }
  return { positions, lanes, rows: firstRow };
}
