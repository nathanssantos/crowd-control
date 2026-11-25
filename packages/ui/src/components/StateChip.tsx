import type { ReactNode } from 'react';
import { cx } from '../cx.ts';
import { TONE_CLASSES, TONE_INK_CLASSES, type Tone } from '../tone.ts';
import { Tooltip } from './Tooltip.tsx';

export interface StateChipProps {
  tone: Tone;
  icon: ReactNode;
  label: string;
  compact?: boolean;
  outlined?: boolean;
  plain?: boolean;
  className?: string;
}

export function StateChip({
  tone,
  icon,
  label,
  compact = false,
  outlined = false,
  plain = false,
  className,
}: StateChipProps) {
  if (compact) {
    return (
      <Tooltip content={label}>
        <span
          className={cx(
            'inline-flex size-5 shrink-0 items-center justify-center',
            TONE_INK_CLASSES[tone],
            className,
          )}
        >
          <span aria-hidden="true" className="inline-flex">
            {icon}
          </span>
          <span className="sr-only">{label}</span>
        </span>
      </Tooltip>
    );
  }
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center gap-1.5 text-xs font-medium whitespace-nowrap',
        !plain && 'rounded-sm px-1.5 py-0.5',
        outlined && 'ring-1 ring-current/60 ring-inset',
        outlined || plain ? TONE_INK_CLASSES[tone] : TONE_CLASSES[tone],
        className,
      )}
    >
      <span aria-hidden="true" className="inline-flex">
        {icon}
      </span>
      {label}
    </span>
  );
}
