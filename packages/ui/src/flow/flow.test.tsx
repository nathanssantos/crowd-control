import { flowSummary, layoutFlow } from '@crowd-control/core';
import type { Flow, FlowNode } from '@crowd-control/protocol';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  FLOW_NODE_MIN_HEIGHT,
  FLOW_NODE_WIDTH,
  flowGeometry,
  inLayoutOrder,
  inReadingOrder,
  viewportShowing,
} from './flowGeometry.ts';
import { FlowGraph } from './FlowGraph.tsx';
import { FlowList } from './FlowList.tsx';
import { FlowSummaryLine } from './FlowSummaryLine.tsx';
import { flowNodeName, flowSummaryParts, type FlowWords } from './flowWords.ts';

const words: FlowWords = {
  states: {
    pending: 'Pending',
    ready: 'Can start',
    running: 'Running',
    waiting: 'Waits for you',
    queued: 'Queued',
    done: 'Done',
    failed: 'Failed',
    blocked: 'Blocked',
    skipped: 'Skipped',
  },
  assumed: 'assumed',
  inside: (count) => `${count} inside`,
  dependsOn: 'Depends on',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  fitAll: 'Fit all',
  doneOf: (done, total) => `${done} of ${total} done`,
  counted: {
    running: (count) => `${count} running`,
    waiting: (count) => `${count} waits for you`,
    blocked: (count) => `${count} blocked`,
  },
};

function node(id: string, overrides: Partial<FlowNode> = {}): FlowNode {
  return {
    id,
    label: id,
    kind: 'item',
    state: 'pending',
    certainty: 'confirmed',
    parentId: null,
    lane: null,
    detail: null,
    startedAt: null,
    endedAt: null,
    refs: {},
    ...overrides,
  };
}

const loop: Flow = {
  id: 'loop',
  title: 'Supplier form',
  nodes: [
    node('survey', { label: 'Survey', state: 'done', lane: 'docs' }),
    node('api', { label: 'API', state: 'running', lane: 'back' }),
    node('screen', { label: 'Screen', state: 'ready', lane: 'front' }),
    node('docs', { label: 'Docs', lane: 'docs', certainty: 'assumed' }),
    node('orphan', { label: 'Orphan', state: 'blocked', lane: 'front', detail: 'needs item 99' }),
    node('inner', { label: 'Inner step', parentId: 'api', kind: 'step' }),
  ],
  edges: [
    { from: 'survey', to: 'api', kind: 'needs' },
    { from: 'survey', to: 'screen', kind: 'needs' },
    { from: 'api', to: 'docs', kind: 'needs' },
    { from: 'screen', to: 'docs', kind: 'needs' },
    { from: 'screen', to: 'orphan', kind: 'then' },
  ],
};
const layout = layoutFlow(loop);

describe('geometry of a flow', () => {
  const geometry = flowGeometry(layout);

  it('a deeper dependency sits one column to the right, by a fixed step', () => {
    const { survey, api, docs } = geometry.nodes;
    if (!survey || !api || !docs) throw new Error('the geometry lost a node');
    const step = api.x - survey.x;
    expect(step).toBeGreaterThan(FLOW_NODE_WIDTH);
    expect(docs.x - api.x).toBe(step);
  });

  it('each lane is a band, one under the other, and every node sits inside its band', () => {
    expect(geometry.lanes.map((lane) => lane.lane)).toEqual(['docs', 'back', 'front']);
    for (const [index, lane] of geometry.lanes.entries()) {
      const previous = geometry.lanes[index - 1];
      expect(lane.y).toBe(previous ? previous.y + previous.height : 0);
    }
    for (const shown of loop.nodes.filter((item) => item.parentId === null)) {
      const band = geometry.lanes.find((lane) => lane.lane === shown.lane);
      const point = geometry.nodes[shown.id];
      if (!band || !point) throw new Error('the geometry lost a lane or a node');
      expect(point.y).toBeGreaterThanOrEqual(band.y);
      expect(point.y + point.height).toBeLessThanOrEqual(band.y + band.height);
    }
  });

  it('two nodes of the same lane and column do not overlap', () => {
    const crowded: Flow = {
      ...loop,
      nodes: [node('a', { lane: 'x' }), node('b', { lane: 'x' })],
      edges: [],
    };
    const points = flowGeometry(layoutFlow(crowded)).nodes;
    if (!points.a || !points.b) throw new Error('the geometry lost a node');
    expect(points.b.x).toBe(points.a.x);
    expect(points.b.y - points.a.y).toBeGreaterThanOrEqual(points.a.height);
  });

  it('lanes alternate a tint, and the whole drawing covers every node', () => {
    expect(geometry.lanes.map((lane) => lane.tinted)).toEqual([false, true, false]);
    for (const point of Object.values(geometry.nodes)) {
      expect(point.x + FLOW_NODE_WIDTH).toBeLessThanOrEqual(geometry.width);
      expect(point.y + point.height).toBeLessThanOrEqual(geometry.height);
    }
  });

  it('a card that was not measured yet takes the smallest height', () => {
    expect(Object.values(geometry.nodes).map((box) => box.height)).toEqual(
      Object.values(geometry.nodes).map(() => FLOW_NODE_MIN_HEIGHT),
    );
  });

  it('a row is as tall as its tallest card, and the shorter cards sit in its middle', () => {
    const tall = flowGeometry(layout, { api: 120 });
    const { api, survey, docs, screen } = tall.nodes;
    const plain = geometry.nodes;
    if (!api || !survey || !docs || !screen || !plain.screen || !plain.api) {
      throw new Error('the geometry lost a node');
    }
    expect(api.height).toBe(120);
    expect(survey.y).toBe(plain.survey?.y);
    expect(screen.y - plain.screen.y).toBe(120 - FLOW_NODE_MIN_HEIGHT);
    const back = tall.lanes.find((lane) => lane.lane === 'back');
    const plainBack = geometry.lanes.find((lane) => lane.lane === 'back');
    expect((back?.height ?? 0) - (plainBack?.height ?? 0)).toBe(120 - FLOW_NODE_MIN_HEIGHT);
    expect(tall.height - geometry.height).toBe(120 - FLOW_NODE_MIN_HEIGHT);
  });

  it('two cards of one row keep the same middle, whatever their heights', () => {
    const sameRow: Flow = {
      ...loop,
      nodes: [node('first', { lane: 'x' }), node('second', { lane: 'x' })],
      edges: [{ from: 'first', to: 'second', kind: 'needs' }],
    };
    const boxes = flowGeometry(layoutFlow(sameRow), { first: 60, second: 132 }).nodes;
    if (!boxes.first || !boxes.second) throw new Error('the geometry lost a node');
    expect(boxes.first.y + boxes.first.height / 2).toBe(boxes.second.y + boxes.second.height / 2);
    expect(boxes.second.y).toBeLessThan(boxes.first.y);
  });

  it('rows of one lane never overlap, whatever the heights', () => {
    const stacked: Flow = {
      ...loop,
      nodes: [node('a', { lane: 'x' }), node('b', { lane: 'x' }), node('c', { lane: 'y' })],
      edges: [],
    };
    const boxes = flowGeometry(layoutFlow(stacked), { a: 200, b: 90, c: 70 }).nodes;
    if (!boxes.a || !boxes.b || !boxes.c) throw new Error('the geometry lost a node');
    expect(boxes.b.y).toBeGreaterThanOrEqual(boxes.a.y + boxes.a.height);
    expect(boxes.c.y).toBeGreaterThanOrEqual(boxes.b.y + boxes.b.height);
  });

  it('a measure smaller than the smallest height does not shrink the card', () => {
    expect(flowGeometry(layout, { api: 10 }).nodes.api?.height).toBe(FLOW_NODE_MIN_HEIGHT);
  });

  it('an empty flow has no size', () => {
    const empty = flowGeometry(layoutFlow({ ...loop, nodes: [], edges: [] }));
    expect(empty.nodes).toEqual({});
    expect(empty.lanes).toEqual([]);
    expect(empty.height).toBe(0);
  });

  it('the order to walk is lane by lane, and left to right inside a lane', () => {
    const top = loop.nodes.filter((item) => item.parentId === null);
    expect(inLayoutOrder(top, layout).map((item) => item.id)).toEqual([
      'survey',
      'docs',
      'api',
      'screen',
      'orphan',
    ]);
  });

  it('the order to read is lane by lane and, inside a lane, column by column', () => {
    const twoRows = {
      positions: {
        first: { column: 0, row: 0 },
        upper: { column: 1, row: 0 },
        lower: { column: 1, row: 1 },
        last: { column: 2, row: 0 },
        other: { column: 0, row: 2 },
      },
      lanes: [
        { lane: 'back', firstRow: 0, rows: 2 },
        { lane: 'front', firstRow: 2, rows: 1 },
      ],
      columns: 3,
      rows: 3,
    };
    const items = ['other', 'last', 'lower', 'upper', 'first'].map((id) => ({ id }));
    expect(inReadingOrder(items, twoRows).map((item) => item.id)).toEqual([
      'first',
      'upper',
      'lower',
      'last',
      'other',
    ]);
    expect(inLayoutOrder(items, twoRows).map((item) => item.id)).toEqual([
      'first',
      'upper',
      'last',
      'lower',
      'other',
    ]);
  });
});

describe('bringing a card into the view', () => {
  const card = (x: number, y: number) => ({ x, y, height: FLOW_NODE_MIN_HEIGHT });

  it('a node inside the view leaves the view where it is', () => {
    expect(
      viewportShowing(card(100, 40), { x: 0, y: 0, zoom: 1 }, { width: 900, height: 480 }),
    ).toBeNull();
  });

  it('a node past the right edge pulls the view just enough to show it whole', () => {
    const next = viewportShowing(
      card(800, 40),
      { x: 0, y: 0, zoom: 1 },
      { width: 900, height: 480 },
    );
    expect(next).toEqual({ x: -(800 + FLOW_NODE_WIDTH + 16 - 900), y: 0, zoom: 1 });
  });

  it('a node above or left of the view comes back with a margin', () => {
    const next = viewportShowing(
      card(100, 40),
      { x: -400, y: -300, zoom: 1 },
      { width: 900, height: 480 },
    );
    expect(next).toEqual({ x: -84, y: -24, zoom: 1 });
  });

  it('a tall card past the bottom edge comes up by its own height', () => {
    const next = viewportShowing(
      { x: 100, y: 400, height: 140 },
      { x: 0, y: 0, zoom: 1 },
      { width: 900, height: 480 },
    );
    expect(next).toEqual({ x: 0, y: -(400 + 140 + 16 - 480), zoom: 1 });
  });
});

describe('words of a flow', () => {
  it('a node is named by its label and its state in lower case', () => {
    expect(flowNodeName('3 · Screen', { state: 'ready' }, words)).toBe('3 · Screen, can start');
  });

  it('the summary says how many are done, then what moves and what waits', () => {
    expect(flowSummaryParts(flowSummary(loop), words)).toEqual([
      '1 of 5 done',
      '1 running',
      '1 blocked',
    ]);
  });

  it('what was skipped comes last, and only where there is a word for it', () => {
    const skipped = { ...loop, nodes: [...loop.nodes, node('old', { state: 'skipped' })] };
    expect(flowSummaryParts(flowSummary(skipped), words).join(' · ')).not.toContain('skipped');
    expect(
      flowSummaryParts(flowSummary(skipped), {
        ...words,
        counted: { ...words.counted, skipped: (count) => `${count} skipped` },
      }).at(-1),
    ).toBe('1 skipped');
  });

  it('the summary line joins the parts, and an empty flow shows nothing', () => {
    const { container, rerender } = render(
      <FlowSummaryLine summary={flowSummary(loop)} words={words} />,
    );
    expect(container).toHaveTextContent('1 of 5 done · 1 running · 1 blocked');
    rerender(<FlowSummaryLine summary={flowSummary({ ...loop, nodes: [] })} words={words} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('flow as a list', () => {
  function renderList(onSelect?: (picked: FlowNode) => void) {
    render(
      <FlowList
        flow={loop}
        layout={layout}
        label="Items of the loop"
        words={words}
        laneLabel={(lane) => lane}
        nodeLabel={(item) => `# ${item.label}`}
        {...(onSelect === undefined ? {} : { onSelect })}
      />,
    );
    return within(screen.getByRole('list', { name: 'Items of the loop' })).getAllByRole('listitem');
  }

  it('is one flat list, grouped by lane and ordered by column, without the inner steps', () => {
    const rows = renderList();
    expect(rows.map((row) => within(row).getByText(/^# /).textContent)).toEqual([
      '# Survey',
      '# Docs',
      '# API',
      '# Screen',
      '# Orphan',
    ]);
  });

  it('a row can carry a note under its identity', () => {
    render(
      <FlowList
        flow={loop}
        layout={layout}
        label="Items with notes"
        words={words}
        noteOf={(item) => (item.state === 'running' ? <span>ends soon</span> : null)}
      />,
    );
    const list = screen.getByRole('list', { name: 'Items with notes' });
    expect(within(list).getAllByText('ends soon')).toHaveLength(1);
  });

  it('each lane is named once, above its rows and outside of them', () => {
    const rows = renderList();
    const list = screen.getByRole('list', { name: 'Items of the loop' });
    expect(list).toHaveTextContent(/^docs# Survey.*# Docs.*back# API.*front# Screen.*# Orphan/);
    expect(rows.filter((row) => /docs|back|front/.test(row.textContent))).toEqual([]);
  });

  it('each row says its state, what it depends on, its detail and what is inside', () => {
    const rows = renderList();
    expect(rows[1]).toHaveTextContent('Pending');
    expect(rows[1]).toHaveTextContent('Depends on: # API, # Screen');
    expect(rows[1]).toHaveTextContent('assumed');
    expect(rows[2]).toHaveTextContent('1 inside');
    expect(rows[4]).toHaveTextContent('needs item 99');
    expect(rows[4]).not.toHaveTextContent('Depends on');
  });

  it('a row can be picked when someone listens', async () => {
    const onSelect = vi.fn<(picked: FlowNode) => void>();
    renderList(onSelect);
    await userEvent.setup().click(screen.getByRole('button', { name: '# Screen' }));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'screen' }));
  });

  it('nobody listens: the rows are text, not buttons', () => {
    renderList();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('flow as a graph', () => {
  function renderGraph(selectedId: string | null = null) {
    const onSelect = vi.fn<(picked: FlowNode) => void>();
    render(
      <div style={{ width: 900, height: 500 }}>
        <FlowGraph
          flow={loop}
          layout={layout}
          label="Flow of the loop"
          words={words}
          selectedId={selectedId}
          onSelect={onSelect}
          laneLabel={(lane) => lane}
        />
      </div>,
    );
    return { onSelect, graph: screen.getByRole('group', { name: 'Flow of the loop' }) };
  }

  it('every node of the level is a button named by its label and state', () => {
    const { graph } = renderGraph();
    for (const name of [
      'Survey, done',
      'API, running',
      'Screen, can start',
      'Docs, pending',
      'Orphan, blocked',
    ]) {
      expect(within(graph).getByRole('button', { name })).toBeInTheDocument();
    }
    expect(within(graph).queryByRole('button', { name: /Inner step/ })).toBeNull();
  });

  it('the buttons come in the order of the layout', () => {
    const { graph } = renderGraph();
    const names = within(graph)
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label'))
      .filter((name) => name?.includes(', '));
    expect(names).toEqual([
      'Survey, done',
      'Docs, pending',
      'API, running',
      'Screen, can start',
      'Orphan, blocked',
    ]);
  });

  it('picking a node tells who listens, and the picked node is marked as current', async () => {
    const { onSelect, graph } = renderGraph('api');
    expect(within(graph).getByRole('button', { name: 'API, running' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    const screenNode = within(graph).getByRole('button', { name: 'Screen, can start' });
    expect(screenNode).not.toHaveAttribute('aria-current');
    await userEvent.setup().click(screenNode);
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'screen' }));
  });

  it('a node says how many steps it has inside', () => {
    const { graph } = renderGraph();
    expect(within(graph).getByRole('button', { name: 'API, running' })).toHaveTextContent(
      '1 inside',
    );
  });

  it('a node is named by its title and state, and described by the rest of what it shows', () => {
    const { graph } = renderGraph();
    expect(within(graph).getByRole('button', { name: 'API, running' })).toHaveAccessibleDescription(
      '1 inside',
    );
    expect(
      within(graph).getByRole('button', { name: 'Orphan, blocked' }),
    ).toHaveAccessibleDescription('needs item 99');
    expect(within(graph).getByRole('button', { name: /^Docs,/ })).toHaveAccessibleDescription(
      'assumed',
    );
  });

  it('the view has named controls to zoom and to fit', () => {
    const { graph } = renderGraph();
    for (const name of ['Zoom in', 'Zoom out', 'Fit all']) {
      expect(within(graph).getByRole('button', { name })).toBeInTheDocument();
    }
  });
});
