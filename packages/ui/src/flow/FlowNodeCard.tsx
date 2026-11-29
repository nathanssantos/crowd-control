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

interface CardIds {
  noteId: string;
  secondId: string;
  insideId: string;
  assumedId: string;
}

function useCardIds(): CardIds {
  return { noteId: useId(), secondId: useId(), insideId: useId(), assumedId: useId() };
}

function hintOf({ node, label, words }: Pick<FlowNodeCardProps, 'node' | 'label' | 'words'>) {
  const named = node.certainty === 'assumed' ? `${label} (${words.assumed})` : label;
  return node.detail === null ? named : `${named} — ${node.detail}`;
}

function describedByOf({
  ids,
  hasSecondLine,
  childCount,
  assumed,
  hasNote,
}: {
  ids: CardIds;
  hasSecondLine: boolean;
  childCount: number;
  assumed: boolean;
  hasNote: boolean;
}): Record<string, string> {
  const describedBy = [
    hasSecondLine ? ids.secondId : null,
    childCount > 0 ? ids.insideId : null,
    assumed ? ids.assumedId : null,
    hasNote ? ids.noteId : null,
  ].filter((id) => id !== null);
  return describedBy.length === 0 ? {} : { 'aria-describedby': describedBy.join(' ') };
}

function cardClasses({
  node,
  assumed,
  selected,
}: {
  node: FlowNode;
  assumed: boolean;
  selected: boolean;
}): string {
  return cx(
    'nodrag nopan flex min-h-14 w-full flex-col justify-center gap-1 rounded-lg border px-3 py-2',
    'text-left text-ink transition-colors duration-150 hover:brightness-105',
    FLOW_NODE_OUTLINES[node.state],
    assumed && 'border-dashed',
    selected && 'ring-2 ring-focus ring-offset-2 ring-offset-canvas',
    FOCUS_RING,
  );
}

function CardTitle({ node, label }: Pick<FlowNodeCardProps, 'node' | 'label'>) {
  return (
    <span className="flex min-w-0 items-start gap-1.5">
      <span className="mt-0.5 inline-flex">
        <FlowKindIcon kind={node.kind} />
      </span>
      <span className="line-clamp-2 min-w-0 text-dense leading-4 font-medium wrap-break-word">
        {label}
      </span>
    </span>
  );
}

function CardStateLine({
  node,
  words,
  childCount,
  insideId,
}: Pick<FlowNodeCardProps, 'node' | 'words' | 'childCount'> & { insideId: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 pl-5.5 text-xs leading-4">
      <span
        className={cx(
          'inline-flex min-w-0 items-center gap-1 font-medium',
          TONE_INK_CLASSES[FLOW_STATE_TONES[node.state]],
        )}
      >
        <FlowStateIcon state={node.state} />
        <span className="truncate">{words.states[node.state]}</span>
      </span>
      {childCount > 0 ? (
        <span id={insideId} className="shrink-0 text-ink-muted tabular-nums">
          {words.inside(childCount)}
        </span>
      ) : null}
    </span>
  );
}

function CardSecondLine({ id, text }: { id: string; text: ReactNode }) {
  if (text === null) return null;
  return (
    <span id={id} className="block min-w-0 truncate pl-5.5 text-xs leading-4 text-ink-muted">
      {text}
    </span>
  );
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
  const ids = useCardIds();
  const assumed = node.certainty === 'assumed';
  const secondLine = node.detail ?? identity ?? null;
  const describedBy = describedByOf({
    ids,
    hasSecondLine: secondLine !== null,
    childCount,
    assumed,
    hasNote: note !== null,
  });
  return (
    <Tooltip content={hintOf({ node, label, words })}>
      <button
        ref={cardRef}
        type="button"
        {...{ [FLOW_NODE_ATTRIBUTE]: node.id }}
        aria-label={flowNodeName(label, { node, words })}
        {...describedBy}
        aria-current={selected ? 'true' : undefined}
        onClick={onSelect}
        className={cardClasses({ node, assumed, selected })}
      >
        <CardTitle node={node} label={label} />
        <CardSecondLine id={ids.secondId} text={secondLine} />
        <CardStateLine node={node} words={words} childCount={childCount} insideId={ids.insideId} />
        {assumed ? (
          <span id={ids.assumedId} hidden>
            {words.assumed}
          </span>
        ) : null}
        {note === null ? null : (
          <span id={ids.noteId} className="block min-w-0 pl-5.5 empty:hidden">
            {note}
          </span>
        )}
      </button>
    </Tooltip>
  );
}
