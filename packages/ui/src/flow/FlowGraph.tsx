import '@xyflow/react/base.css';
import type { FlowLayout } from '@crowd-control/core';
import type { Flow, FlowNode } from '@crowd-control/protocol';
import {
  type Edge,
  Handle,
  MarkerType,
  type Node,
  type NodeProps,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useViewport,
} from '@xyflow/react';
import {
  createContext,
  type FocusEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { IconButton } from '../components/IconButton.tsx';
import { cx } from '../cx.ts';
import { FitIcon, ZoomInIcon, ZoomOutIcon } from './flowIcons.ts';
import {
  FLOW_NODE_WIDTH,
  FLOW_OPENING_VIEWPORT,
  type FlowBox,
  type FlowCardHeights,
  type FlowGeometry,
  flowGeometry,
  inLayoutOrder,
  viewportShowing,
} from './flowGeometry.ts';
import { FLOW_NODE_ATTRIBUTE, FlowNodeCard } from './FlowNodeCard.tsx';
import type { FlowWords } from './flowWords.ts';

const STEP_NODE = 'step';
const LANE_NODE = 'lane';
const LANE_BLEED = 4000;
const FIT_PADDING = 0.12;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 1.5;
const ID_SEPARATOR = '\u0000';
const TAKES_THE_POINTER = { pointerEvents: 'all' } as const;
const PANE_ATTRIBUTE = 'data-flow-pane';
const HIDDEN_HANDLE = 'pointer-events-none! border-0! bg-transparent! opacity-0';
const ATTRIBUTION_CLASSES = String.raw`[&_.react-flow\_\_attribution]:bg-surface! [&_.react-flow\_\_attribution_a]:text-ink-muted!`;

export interface FlowNodeToReveal {
  nodeId: string;
  request: string;
}

export interface FlowGraphProps {
  flow: Flow;
  layout: FlowLayout;
  parentId?: string | null;
  label: string;
  words: FlowWords;
  selectedId?: string | null;
  onSelect?: (node: FlowNode) => void;
  nodeLabel?: (node: FlowNode) => string;
  laneLabel?: (lane: string | null) => string | null;
  identityOf?: (node: FlowNode) => ReactNode;
  noteOf?: (node: FlowNode) => ReactNode;
  toolbar?: ReactNode;
  reveal?: FlowNodeToReveal | null;
  className?: string;
}

interface CardSetup {
  words: FlowWords;
  selectedId: string | null;
  childCountOf: (nodeId: string) => number;
  labelOf: (node: FlowNode) => string;
  identityOf: (node: FlowNode) => ReactNode;
  noteOf: (node: FlowNode) => ReactNode;
  select: (node: FlowNode) => void;
  reportHeight: (nodeId: string, height: number) => void;
}

const CardSetupContext = createContext<CardSetup | null>(null);

type StepNode = Node<{ node: FlowNode; box: FlowBox }, typeof STEP_NODE>;
type LaneNode = Node<{ tinted: boolean }, typeof LANE_NODE>;

function paneOf(element: Element): DOMRect | null {
  return element.closest(`[${PANE_ATTRIBUTE}]`)?.getBoundingClientRect() ?? null;
}

function StepNodeView({ data }: NodeProps<StepNode>) {
  const setup = useContext(CardSetupContext);
  const { getViewport, setViewport } = useReactFlow();
  const card = useRef<HTMLButtonElement>(null);
  const { node, box } = data;
  const reportHeight = setup?.reportHeight;

  useLayoutEffect(() => {
    const element = card.current;
    if (element === null || reportHeight === undefined) return;
    const measure = () => {
      reportHeight(node.id, element.offsetHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [node.id, reportHeight]);

  if (setup === null) return null;
  const identity = setup.identityOf(node);
  const bringIntoView = (event: FocusEvent<HTMLElement>) => {
    if (!event.target.matches(':focus-visible')) return;
    const room = paneOf(event.currentTarget);
    const next = room === null ? null : viewportShowing(box, getViewport(), room);
    if (next !== null) void setViewport(next);
  };
  return (
    <div className="flex h-full w-full items-center" onFocus={bringIntoView}>
      <Handle
        type="target"
        position={Position.Left}
        isConnectable={false}
        className={HIDDEN_HANDLE}
      />
      <FlowNodeCard
        node={node}
        label={setup.labelOf(node)}
        words={setup.words}
        selected={setup.selectedId === node.id}
        childCount={setup.childCountOf(node.id)}
        cardRef={card}
        {...(identity === null || identity === undefined ? {} : { identity })}
        note={setup.noteOf(node)}
        onSelect={() => {
          setup.select(node);
        }}
      />
      <Handle
        type="source"
        position={Position.Right}
        isConnectable={false}
        className={HIDDEN_HANDLE}
      />
    </div>
  );
}

function LaneNodeView({ data }: NodeProps<LaneNode>) {
  return (
    <div
      aria-hidden="true"
      className={cx('h-full w-full border-y border-line/60', data.tinted && 'bg-raised/50')}
    />
  );
}

const NODE_TYPES = { [STEP_NODE]: StepNodeView, [LANE_NODE]: LaneNodeView };

function LaneNames({
  geometry,
  laneLabel,
}: {
  geometry: FlowGeometry;
  laneLabel: (lane: string | null) => string | null;
}) {
  const viewport = useViewport();
  return (
    <div
      aria-hidden="true"
      className="relative w-28 shrink-0 overflow-hidden border-r border-line max-sm:w-20"
    >
      {geometry.lanes.map((lane, index) => (
        <span
          key={index}
          className={cx(
            'absolute inset-x-0 overflow-hidden border-y border-line/60 px-2 pt-1.5 text-xs font-medium',
            'text-ink-muted',
            lane.tinted && 'bg-raised/50',
          )}
          style={{
            top: lane.y * viewport.zoom + viewport.y,
            height: lane.height * viewport.zoom,
          }}
        >
          <span className="line-clamp-2 wrap-break-word">{laneLabel(lane.lane)}</span>
        </span>
      ))}
    </div>
  );
}

interface FitOptions {
  padding: number;
  maxZoom: number;
  nodes: { id: string }[];
}

function fitOptionsFor(stepIds: string[]): FitOptions {
  return { padding: FIT_PADDING, maxZoom: 1, nodes: stepIds.map((id) => ({ id })) };
}

interface ViewControlsProps {
  words: FlowWords;
  fit: FitOptions;
  toolbar: ReactNode;
}

function ViewControls({ words, fit, toolbar }: ViewControlsProps) {
  const { zoomIn, zoomOut, fitView } = useReactFlow();
  return (
    <div className="flex shrink-0 items-center gap-1 border-b border-line px-2 py-1">
      <div className="flex min-w-0 flex-1 items-center">{toolbar}</div>
      <IconButton
        label={words.zoomIn}
        onClick={() => {
          void zoomIn();
        }}
      >
        <ZoomInIcon />
      </IconButton>
      <IconButton
        label={words.zoomOut}
        onClick={() => {
          void zoomOut();
        }}
      >
        <ZoomOutIcon />
      </IconButton>
      <IconButton
        label={words.fitAll}
        onClick={() => {
          void fitView(fit);
        }}
      >
        <FitIcon />
      </IconButton>
    </div>
  );
}

interface RevealOnRequestProps {
  reveal: FlowNodeToReveal | null;
  geometry: FlowGeometry;
}

function RevealOnRequest({ reveal, geometry }: RevealOnRequestProps) {
  const { getViewport, setViewport } = useReactFlow();
  const anchor = useRef<HTMLSpanElement>(null);
  const nodeId = reveal?.nodeId ?? null;
  const request = reveal?.request ?? null;
  const box = nodeId === null ? undefined : geometry.nodes[nodeId];
  const boxX = box?.x;
  const boxY = box?.y;
  const boxHeight = box?.height;

  useEffect(() => {
    const pane = anchor.current?.closest(`[${PANE_ATTRIBUTE}]`);
    if (!pane || nodeId === null || boxX === undefined || boxY === undefined) return;
    const next = viewportShowing(
      { x: boxX, y: boxY, height: boxHeight ?? 0 },
      getViewport(),
      pane.getBoundingClientRect(),
    );
    if (next !== null) void setViewport(next);
    pane
      .querySelector<HTMLElement>(`[${FLOW_NODE_ATTRIBUTE}="${CSS.escape(nodeId)}"]`)
      ?.focus({ preventScroll: true });
  }, [nodeId, request, boxX, boxY, boxHeight, getViewport, setViewport]);

  return <span ref={anchor} hidden />;
}

function edgeLook(kind: 'then' | 'needs', touchesRunning: boolean) {
  const stroke = touchesRunning ? 'var(--color-accent)' : 'var(--color-line-strong)';
  return kind === 'needs'
    ? {
        style: { stroke, strokeWidth: 1.5 },
        markerEnd: { type: MarkerType.ArrowClosed, color: stroke, width: 16, height: 16 },
      }
    : { style: { stroke, strokeWidth: 1, opacity: 0.6 } };
}

export function FlowGraph({
  flow,
  layout,
  parentId = null,
  label,
  words,
  selectedId = null,
  onSelect,
  nodeLabel,
  laneLabel,
  identityOf,
  noteOf,
  toolbar = null,
  reveal = null,
  className,
}: FlowGraphProps) {
  const [heights, setHeights] = useState<FlowCardHeights>({});
  const reportHeight = useCallback((nodeId: string, height: number) => {
    if (height <= 0) return;
    setHeights((known) => (known[nodeId] === height ? known : { ...known, [nodeId]: height }));
  }, []);
  const geometry = useMemo(() => flowGeometry(layout, heights), [layout, heights]);
  const shown = useMemo(
    () =>
      inLayoutOrder(
        flow.nodes.filter((node) => node.parentId === parentId),
        layout,
      ),
    [flow.nodes, layout, parentId],
  );

  const nodes = useMemo<(StepNode | LaneNode)[]>(() => {
    const lanes: LaneNode[] = geometry.lanes.map((lane, index) => ({
      id: `lane:${index}`,
      type: LANE_NODE,
      position: { x: -LANE_BLEED, y: lane.y },
      width: geometry.width + LANE_BLEED * 2,
      height: lane.height,
      data: { tinted: lane.tinted },
      selectable: false,
      draggable: false,
      focusable: false,
      zIndex: -1,
    }));
    const steps: StepNode[] = shown.flatMap((node) => {
      const box = geometry.nodes[node.id];
      if (box === undefined) return [];
      return [
        {
          id: node.id,
          type: STEP_NODE,
          position: { x: box.x, y: box.y },
          width: FLOW_NODE_WIDTH,
          height: box.height,
          style: TAKES_THE_POINTER,
          data: { node, box },
        },
      ];
    });
    return [...lanes, ...steps];
  }, [geometry, shown]);

  const edges = useMemo<Edge[]>(() => {
    const stateOf = new Map(shown.map((node) => [node.id, node.state]));
    return flow.edges
      .filter((edge) => stateOf.has(edge.from) && stateOf.has(edge.to))
      .map((edge) => ({
        id: `${edge.kind}:${edge.from}:${edge.to}`,
        source: edge.from,
        target: edge.to,
        type: 'smoothstep',
        focusable: false,
        selectable: false,
        ...edgeLook(
          edge.kind,
          stateOf.get(edge.from) === 'running' || stateOf.get(edge.to) === 'running',
        ),
      }));
  }, [flow.edges, shown]);

  const nodeSet = shown.map((node) => node.id).join(ID_SEPARATOR);
  const fit = useMemo(
    () => fitOptionsFor(nodeSet === '' ? [] : nodeSet.split(ID_SEPARATOR)),
    [nodeSet],
  );

  const setup = useMemo<CardSetup>(
    () => ({
      words,
      selectedId,
      childCountOf: (nodeId) => flow.nodes.filter((node) => node.parentId === nodeId).length,
      labelOf: nodeLabel ?? ((node) => node.label),
      identityOf: identityOf ?? (() => null),
      noteOf: noteOf ?? (() => null),
      select: onSelect ?? (() => undefined),
      reportHeight,
    }),
    [flow.nodes, identityOf, nodeLabel, noteOf, onSelect, reportHeight, selectedId, words],
  );

  return (
    <div
      role="group"
      aria-label={label}
      className={cx('flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden', className)}
    >
      <CardSetupContext value={setup}>
        <ReactFlowProvider>
          <ViewControls words={words} fit={fit} toolbar={toolbar} />
          <div className="flex min-h-0 flex-1">
            {laneLabel === undefined ? null : (
              <LaneNames geometry={geometry} laneLabel={laneLabel} />
            )}
            <div {...{ [PANE_ATTRIBUTE]: '' }} className="relative min-w-0 flex-1">
              <ReactFlow
                className={ATTRIBUTION_CLASSES}
                nodes={nodes}
                edges={edges}
                nodeTypes={NODE_TYPES}
                defaultViewport={FLOW_OPENING_VIEWPORT}
                minZoom={MIN_ZOOM}
                maxZoom={MAX_ZOOM}
                nodesDraggable={false}
                nodesConnectable={false}
                nodesFocusable={false}
                edgesFocusable={false}
                elementsSelectable={false}
                deleteKeyCode={null}
                zoomOnScroll={false}
                zoomOnDoubleClick={false}
                panOnScroll
                disableKeyboardA11y
              >
                <RevealOnRequest reveal={reveal} geometry={geometry} />
              </ReactFlow>
            </div>
          </div>
        </ReactFlowProvider>
      </CardSetupContext>
    </div>
  );
}
