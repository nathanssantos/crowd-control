import type { FlowNode } from '@crowd-control/protocol';
import { type ReactNode, type Ref, useId } from 'react';
import { Tooltip } from '../components/Tooltip.tsx';
import { cx } from '../cx.ts';
import { FOCUS_RING } from '../focusRing.ts';
import { TONE_INK_CLASSES } from '../tone.ts';
import { FlowKindIcon, FlowStateIcon } from './flowLooks.tsx';
import { FLOW_NODE_OUTLINES, FLOW_STATE_TONES } from './flowTones.ts';
import { flowNodeName, type FlowWords } from './flowWords.ts';

export const FLOW_NODE_ATTRIBUTE = 'data-flow-node';

export interface FlowNodeCardProps {
  node: FlowNode;
  label: string;
  words: FlowWords;
  selected: boolean;
  childCount: number;
  identity?: ReactNode;
  note?: ReactNode;
  cardRef?: Ref<HTMLButtonElement>;
  onSelect: () => void;
}

export function FlowNodeCard({
  node,
  label,
  words,
  selected,
  childCount,
  identity,
  note = null,
  cardRef,
  onSelect,
}: FlowNodeCardProps) {
  const noteId = useId();
  const secondId = useId();
  const insideId = useId();
  const assumedId = useId();
  const assumed = node.certainty === 'assumed';
  const stateWord = words.states[node.state];
  const named = assumed ? `${label} (${words.assumed})` : label;
  const hint = node.detail === null ? named : `${named} — ${node.detail}`;
  const secondLine = node.detail ?? identity ?? null;
  const describedBy = [
    secondLine === null ? null : secondId,
    childCount > 0 ? insideId : null,
    assumed ? assumedId : null,
    note === null ? null : noteId,
  ].filter((id) => id !== null);
  return (
    <Tooltip content={hint}>
      <button
        ref={cardRef}
        type="button"
        {...{ [FLOW_NODE_ATTRIBUTE]: node.id }}
        aria-label={flowNodeName(label, node, words)}
        {...(describedBy.length === 0 ? {} : { 'aria-describedby': describedBy.join(' ') })}
        aria-current={selected ? 'true' : undefined}
        onClick={onSelect}
        className={cx(
          'nodrag nopan flex min-h-14 w-full flex-col justify-center gap-1 rounded-lg border px-3 py-2',
          'text-left text-ink transition-colors duration-150 hover:brightness-105',
          FLOW_NODE_OUTLINES[node.state],
          assumed && 'border-dashed',
          selected && 'ring-2 ring-focus ring-offset-2 ring-offset-canvas',
          FOCUS_RING,
        )}
      >
        <span className="flex min-w-0 items-start gap-1.5">
          <span className="mt-0.5 inline-flex">
            <FlowKindIcon kind={node.kind} />
          </span>
          <span className="line-clamp-2 min-w-0 text-dense leading-4 font-medium wrap-break-word">
            {label}
          </span>
        </span>
        {secondLine === null ? null : (
          <span
            id={secondId}
            className="block min-w-0 truncate pl-5.5 text-xs leading-4 text-ink-muted"
          >
            {secondLine}
          </span>
        )}
        <span className="flex min-w-0 items-center gap-1.5 pl-5.5 text-xs leading-4">
          <span
            className={cx(
              'inline-flex min-w-0 items-center gap-1 font-medium',
              TONE_INK_CLASSES[FLOW_STATE_TONES[node.state]],
            )}
          >
            <FlowStateIcon state={node.state} />
            <span className="truncate">{stateWord}</span>
          </span>
          {childCount > 0 ? (
            <span id={insideId} className="shrink-0 text-ink-muted tabular-nums">
              {words.inside(childCount)}
            </span>
          ) : null}
        </span>
        {assumed ? (
          <span id={assumedId} hidden>
            {words.assumed}
          </span>
        ) : null}
        {note === null ? null : (
          <span id={noteId} className="block min-w-0 pl-5.5 empty:hidden">
            {note}
          </span>
        )}
      </button>
    </Tooltip>
  );
}
