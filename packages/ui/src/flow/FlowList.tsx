import type { FlowLayout } from '@crowd-control/core';
import type { Flow, FlowNode } from '@crowd-control/protocol';
import { type ReactNode, type RefObject, useEffect, useRef } from 'react';
import { cx } from '../cx.ts';
import { TOUCH_TARGET } from '../controlSize.ts';
import { FOCUS_RING } from '../focusRing.ts';
import { useBodyText } from '../textScale.ts';
import { inReadingOrder } from './flowGeometry.ts';
import type { FlowNodeToReveal } from './FlowGraph.tsx';
import { FLOW_NODE_ATTRIBUTE } from './FlowNodeCard.tsx';
import { FlowKindIcon } from './flowLooks.tsx';
import { FlowStateChip } from './FlowStateChip.tsx';
import type { FlowWords } from './flowWords.ts';

export interface FlowListProps {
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
  reveal?: FlowNodeToReveal | null;
  className?: string;
}

interface LaneGroup {
  lane: string | null;
  nodes: FlowNode[];
}

function lanesOf(shown: FlowNode[]): LaneGroup[] {
  return shown.reduce<LaneGroup[]>((groups, node) => {
    const last = groups.at(-1);
    if (last?.lane === node.lane) last.nodes.push(node);
    else groups.push({ lane: node.lane, nodes: [node] });
    return groups;
  }, []);
}

function useRevealRow(list: RefObject<HTMLDivElement | null>, reveal: FlowNodeToReveal | null) {
  const revealedId = reveal?.nodeId ?? null;
  const revealRequest = reveal?.request ?? null;
  useEffect(() => {
    if (revealedId === null) return;
    const row = list.current?.querySelector<HTMLElement>(
      `[${FLOW_NODE_ATTRIBUTE}="${CSS.escape(revealedId)}"]`,
    );
    row?.scrollIntoView({ block: 'nearest' });
    row?.querySelector('button')?.focus({ preventScroll: true });
  }, [list, revealedId, revealRequest]);
}

interface FlowListRowProps {
  node: FlowNode;
  words: FlowWords;
  text: string;
  needs: string[];
  childCount: number;
  selected: boolean;
  onSelect: ((node: FlowNode) => void) | undefined;
  identity: ReactNode;
  note: ReactNode;
}

function RowName({
  node,
  text,
  selected,
  onSelect,
}: Pick<FlowListRowProps, 'node' | 'text' | 'selected' | 'onSelect'>) {
  const bodyText = useBodyText();
  if (onSelect === undefined) {
    return <span className={cx('min-w-0 font-medium wrap-break-word', bodyText)}>{text}</span>;
  }
  return (
    <button
      type="button"
      aria-current={selected ? 'true' : undefined}
      onClick={() => {
        onSelect(node);
      }}
      className={cx(
        'min-w-0 rounded-sm text-left font-medium wrap-break-word underline-offset-2 hover:underline',
        bodyText,
        selected && 'underline',
        FOCUS_RING,
        TOUCH_TARGET,
      )}
    >
      {text}
    </button>
  );
}

function FlowListRow({
  node,
  words,
  text,
  needs,
  childCount,
  selected,
  onSelect,
  identity,
  note,
}: FlowListRowProps) {
  return (
    <div
      role="listitem"
      {...{ [FLOW_NODE_ATTRIBUTE]: node.id }}
      className="flex flex-col gap-1 border-b border-line py-2.5 last:border-b-0"
    >
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <FlowKindIcon kind={node.kind} />
        <RowName node={node} text={text} selected={selected} onSelect={onSelect} />
        <FlowStateChip state={node.state} words={words} />
        {node.certainty === 'assumed' ? (
          <span className="text-xs text-ink-muted">{words.assumed}</span>
        ) : null}
        {childCount > 0 ? (
          <span className="text-xs text-ink-muted tabular-nums">{words.inside(childCount)}</span>
        ) : null}
      </span>
      {identity}
      {note}
      {node.detail === null ? null : (
        <span className="text-dense wrap-break-word text-ink-muted">{node.detail}</span>
      )}
      {needs.length === 0 ? null : (
        <span className="text-xs wrap-break-word text-ink-muted">
          {words.dependsOn}: {needs.join(', ')}
        </span>
      )}
    </div>
  );
}

function needsLabeller({
  flow,
  shown,
  nodeLabel,
}: {
  flow: Flow;
  shown: FlowNode[];
  nodeLabel: (node: FlowNode) => string;
}): (node: FlowNode) => string[] {
  const byId = new Map(shown.map((node) => [node.id, node]));
  return (node) =>
    flow.edges.flatMap((edge) => {
      const needed = edge.kind === 'needs' && edge.to === node.id ? byId.get(edge.from) : undefined;
      return needed ? [nodeLabel(needed)] : [];
    });
}

function LaneHeading({ lane }: { lane: string | null }) {
  if (lane === null) return null;
  return (
    <div className="text-xs font-semibold tracking-label text-ink-muted uppercase">{lane}</div>
  );
}

export function FlowList({
  flow,
  layout,
  parentId = null,
  label,
  words,
  selectedId = null,
  onSelect,
  nodeLabel = (node) => node.label,
  laneLabel = () => null,
  identityOf = () => null,
  noteOf = () => null,
  reveal = null,
  className,
}: FlowListProps) {
  const list = useRef<HTMLDivElement>(null);
  useRevealRow(list, reveal);

  const shown = inReadingOrder(
    flow.nodes.filter((node) => node.parentId === parentId),
    layout,
  );
  const needsOf = needsLabeller({ flow, shown, nodeLabel });

  return (
    <div ref={list} role="list" aria-label={label} className={cx('flex flex-col gap-3', className)}>
      {lanesOf(shown).map((group) => (
        <div key={group.lane ?? ''} className="flex flex-col">
          <LaneHeading lane={laneLabel(group.lane)} />
          {group.nodes.map((node) => (
            <FlowListRow
              key={node.id}
              node={node}
              words={words}
              text={nodeLabel(node)}
              needs={needsOf(node)}
              childCount={flow.nodes.filter((other) => other.parentId === node.id).length}
              selected={selectedId === node.id}
              onSelect={onSelect}
              identity={identityOf(node)}
              note={noteOf(node)}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
