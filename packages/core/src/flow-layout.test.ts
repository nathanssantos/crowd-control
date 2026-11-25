import type { Flow, FlowNode } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { layoutFlow } from './flow-layout.ts';

function node(id: string, lane: string | null, parentId: string | null = null): FlowNode {
  return {
    id,
    label: id,
    kind: 'item',
    state: 'pending',
    certainty: 'confirmed',
    parentId,
    lane,
    detail: null,
    startedAt: null,
    endedAt: null,
    refs: {},
  };
}

function flow(nodes: FlowNode[], edges: [string, string][]): Flow {
  return {
    id: 'f',
    title: '',
    nodes,
    edges: edges.map(([from, to]) => ({ from, to, kind: 'needs' })),
  };
}

describe('where each box of a flow goes', () => {
  it('a box sits one column after the deepest box it needs', () => {
    const layout = layoutFlow(
      flow(
        [node('1', 'docs'), node('2', 'back'), node('3', 'front'), node('4', 'docs')],
        [
          ['1', '2'],
          ['1', '3'],
          ['2', '4'],
          ['3', '4'],
        ],
      ),
    );
    expect(layout.positions).toEqual({
      '1': { column: 0, row: 0 },
      '4': { column: 2, row: 0 },
      '2': { column: 1, row: 1 },
      '3': { column: 1, row: 2 },
    });
    expect(layout.lanes).toEqual([
      { lane: 'docs', firstRow: 0, rows: 1 },
      { lane: 'back', firstRow: 1, rows: 1 },
      { lane: 'front', firstRow: 2, rows: 1 },
    ]);
    expect([layout.columns, layout.rows]).toEqual([3, 3]);
  });

  it('boxes of the same lane in the same column stack, and the lane grows to hold them', () => {
    const layout = layoutFlow(
      flow([node('a', 'agents'), node('b', 'agents'), node('c', 'agents'), node('d', 'steps')], []),
    );
    expect(layout.positions).toEqual({
      a: { column: 0, row: 0 },
      b: { column: 0, row: 1 },
      c: { column: 0, row: 2 },
      d: { column: 0, row: 3 },
    });
    expect(layout.lanes).toEqual([
      { lane: 'agents', firstRow: 0, rows: 3 },
      { lane: 'steps', firstRow: 3, rows: 1 },
    ]);
  });

  it('a cycle of dependencies still gets a position for every box', () => {
    const layout = layoutFlow(
      flow(
        [node('a', null), node('b', null)],
        [
          ['a', 'b'],
          ['b', 'a'],
        ],
      ),
    );
    expect(Object.keys(layout.positions).sort()).toEqual(['a', 'b']);
    expect(layout.columns).toBe(2);
  });

  it('a box that needs itself stays in the first column', () => {
    expect(layoutFlow(flow([node('a', null)], [['a', 'a']])).positions).toEqual({
      a: { column: 0, row: 0 },
    });
  });

  it('boxes inside another box are laid out on their own level', () => {
    const nested = flow(
      [
        node('parent', 'agents'),
        node('child-1', 'agents', 'parent'),
        node('child-2', 'agents', 'parent'),
      ],
      [
        ['parent', 'child-1'],
        ['child-1', 'child-2'],
      ],
    );
    expect(Object.keys(layoutFlow(nested).positions)).toEqual(['parent']);
    expect(layoutFlow(nested, 'parent').positions).toEqual({
      'child-1': { column: 0, row: 0 },
      'child-2': { column: 1, row: 0 },
    });
  });

  it('an empty flow has no size', () => {
    expect(layoutFlow(flow([], []))).toEqual({ positions: {}, lanes: [], columns: 0, rows: 0 });
  });
});
