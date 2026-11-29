import type { ReactNode } from 'react';
import { CLAMPED_TEXT_ATTRIBUTE } from '../focusRing.ts';
import { TOUCH_TARGET } from '../controlSize.ts';
import { cx } from '../cx.ts';
import { useBodyText } from '../textScale.ts';
import { OptionTag } from './OptionTag.tsx';

export interface OptionBodyProps {
  controlId: string;
  control: ReactNode;
  label: string;
  tag?: string;
  description?: string;
  descriptionId: string;
  descriptionClamped: boolean;
  onChooseOutsideTheLabel: () => void;
}

function clampedMarker(clamped: boolean): Record<string, string> {
  return clamped ? { [CLAMPED_TEXT_ATTRIBUTE]: '' } : {};
}

function isOutsideTheLabel(target: EventTarget): boolean {
  return target instanceof Element && target.closest('label, button') === null;
}

export function OptionBody({
  controlId,
  control,
  label,
  tag,
  description,
  descriptionId,
  descriptionClamped,
  onChooseOutsideTheLabel,
}: OptionBodyProps) {
  const bodyText = useBodyText();
  return (
    <div
      role="presentation"
      className={cx('flex flex-col justify-center gap-0.5', TOUCH_TARGET)}
      onClick={(event) => {
        if (isOutsideTheLabel(event.target)) onChooseOutsideTheLabel();
      }}
    >
      <label
        htmlFor={controlId}
        className={cx('flex items-center gap-2.5 leading-6 text-ink', bodyText)}
      >
        {control}
        <span className="min-w-0">
          {label}
          {tag === undefined ? null : (
            <>
              {' '}
              <OptionTag>{tag}</OptionTag>
            </>
          )}
        </span>
      </label>
      {description ? (
        <span
          id={descriptionId}
          className={cx('pl-7.5 text-xs text-ink-muted', descriptionClamped && 'line-clamp-2')}
          {...clampedMarker(descriptionClamped)}
        >
          {description}
        </span>
      ) : null}
    </div>
  );
}
