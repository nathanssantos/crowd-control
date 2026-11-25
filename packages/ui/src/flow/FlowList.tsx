import type { FlowLayout } from '@crowd-control/core';
import type { Flow, FlowNode } from '@crowd-control/protocol';
import { type ReactNode, useEffect, useRef } from 'react';
import { cx } from '../cx.ts';
import { TOUCH_TARGET } from '../controlSize.ts';
import { FOCUS_RING } from '../focusRing.ts';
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
  const revealedId = reveal?.nodeId ?? null;
  const revealRequest = reveal?.request ?? null;

  useEffect(() => {
    if (revealedId === null) return;
    const row = list.current?.querySelector<HTMLElement>(
      `[${FLOW_NODE_ATTRIBUTE}="${CSS.escape(revealedId)}"]`,
    );
    row?.scrollIntoView({ block: 'nearest' });
    row?.querySelector('button')?.focus({ preventScroll: true });
  }, [revealedId, revealRequest]);

  const shown = inReadingOrder(
    flow.nodes.filter((node) => node.parentId === parentId),
    layout,
  );
  const byId = new Map(shown.map((node) => [node.id, node]));
  const needsOf = (node: FlowNode) =>
    flow.edges.flatMap((edge) => {
      const needed = edge.kind === 'needs' && edge.to === node.id ? byId.get(edge.from) : undefined;
      return needed ? [nodeLabel(needed)] : [];
    });

  const lanes = shown.reduce<{ lane: string | null; nodes: FlowNode[] }[]>((groups, node) => {
    const last = groups.at(-1);
    if (last?.lane === node.lane) last.nodes.push(node);
    else groups.push({ lane: node.lane, nodes: [node] });
    return groups;
  }, []);

  return (
    <div ref={list} role="list" aria-label={label} className={cx('flex flex-col gap-3', className)}>
      {lanes.map((group) => {
        const lane = laneLabel(group.lane);
        return (
          <div key={group.lane ?? ''} className="flex flex-col">
            {lane === null ? null : (
              <div className="text-xs font-semibold tracking-label text-ink-muted uppercase">
                {lane}
              </div>
            )}
            {group.nodes.map((node) => {
              const needs = needsOf(node);
              const childCount = flow.nodes.filter((other) => other.parentId === node.id).length;
              const text = nodeLabel(node);
              return (
                <div
                  key={node.id}
                  role="listitem"
                  {...{ [FLOW_NODE_ATTRIBUTE]: node.id }}
                  className="flex flex-col gap-1 border-b border-line py-2.5 last:border-b-0"
                >
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <FlowKindIcon kind={node.kind} />
                    {onSelect === undefined ? (
                      <span className="min-w-0 text-sm font-medium wrap-break-word">{text}</span>
                    ) : (
                      <button
                        type="button"
                        aria-current={selectedId === node.id ? 'true' : undefined}
                        onClick={() => {
                          onSelect(node);
                        }}
                        className={cx(
                          'min-w-0 rounded-sm text-left text-sm font-medium wrap-break-word underline-offset-2 hover:underline',
                          selectedId === node.id && 'underline',
                          FOCUS_RING,
                          TOUCH_TARGET,
                        )}
                      >
                        {text}
                      </button>
                    )}
                    <FlowStateChip state={node.state} words={words} />
                    {node.certainty === 'assumed' ? (
                      <span className="text-xs text-ink-muted">{words.assumed}</span>
                    ) : null}
                    {childCount > 0 ? (
                      <span className="text-xs text-ink-muted tabular-nums">
                        {words.inside(childCount)}
                      </span>
                    ) : null}
                  </span>
                  {identityOf(node)}
                  {noteOf(node)}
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
            })}
          </div>
        );
      })}
    </div>
  );
}
