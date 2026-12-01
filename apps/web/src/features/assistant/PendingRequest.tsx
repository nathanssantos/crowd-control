import type { AssistantStatus } from '@crowd-control/protocol';
import {
  CancelRequestIcon,
  cx,
  IconButton,
  type IconButtonSize,
  SendNowIcon,
} from '@crowd-control/ui';
import { type CSSProperties, useEffect, useState } from 'react';
import { messages } from '../../messages.ts';
import {
  CIRCLE_BOTTOM_ROW,
  CIRCLE_ROW,
  type CircleRowPlace,
  ICON_HALO,
  tooltipPropsOf,
} from './circleRow.ts';
import { useCircleControlSize } from './useCircleControlSize.ts';

const words = messages.assistant;
const TYPING_TARGETS = 'input, textarea, select, [contenteditable="true"], [role="combobox"]';

export type Pending = NonNullable<AssistantStatus['pendingRequest']>;

interface CountdownStart {
  pending: Pending;
  delayMs: number;
}

function timeLeftOf({ pending, delayMs }: CountdownStart, now: number) {
  const leftMs = Math.max(0, Date.parse(pending.sendsAt) - now);
  return { leftMs, fraction: delayMs <= 0 ? 0 : Math.min(1, leftMs / delayMs) };
}

interface PendingKeys {
  pending: Pending | null;
  onSend: () => void;
  onCancel: () => void;
}

function useKeysWhilePending({ pending, onSend, onCancel }: PendingKeys) {
  useEffect(() => {
    if (pending === null) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof Element && event.target.closest(TYPING_TARGETS) !== null) return;
      if (event.key === 'Enter') {
        event.preventDefault();
        onSend();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [pending, onSend, onCancel]);
}

function AnnouncementOfOneRequest({
  pending,
  destination,
}: {
  pending: Pending;
  destination: string;
}) {
  const [first] = useState(() => words.pendingAnnounced(pending.text, destination));
  const [firstText] = useState(pending.text);
  return (
    <>
      <p aria-live="polite" className="sr-only">
        {first}
      </p>
      <p aria-live="polite" className="sr-only">
        {pending.text === firstText ? '' : words.pendingCorrected(pending.text)}
      </p>
    </>
  );
}

export function PendingAnnouncement({
  pending,
  destination,
}: {
  pending: Pending | null;
  destination: string;
}) {
  if (pending === null) return null;
  return <AnnouncementOfOneRequest key={pending.id} pending={pending} destination={destination} />;
}

function Countdown({
  pending,
  delayMs,
  reducedMotion,
}: {
  pending: Pending;
  delayMs: number;
  reducedMotion: boolean;
}) {
  const [start] = useState(() => timeLeftOf({ pending, delayMs }, Date.now()));
  const style = {
    '--pending-from': `${String(start.fraction * 100)}%`,
    width: `${String(start.fraction * 100)}%`,
    ...(reducedMotion
      ? {}
      : { animation: `pending-request-countdown ${String(start.leftMs)}ms linear forwards` }),
  } as CSSProperties;
  return (
    <div aria-hidden="true" className="h-0.5 w-full overflow-hidden rounded-full bg-line">
      <div data-countdown="" className="h-full rounded-full bg-accent" style={style} />
    </div>
  );
}

function Ring({
  pending,
  delayMs,
  reducedMotion,
}: {
  pending: Pending;
  delayMs: number;
  reducedMotion: boolean;
}) {
  const [start] = useState(() => timeLeftOf({ pending, delayMs }, Date.now()));
  const style = {
    '--pending-from': String(1 - start.fraction),
    strokeDashoffset: String(1 - start.fraction),
    ...(reducedMotion
      ? {}
      : { animation: `pending-request-ring ${String(start.leftMs)}ms linear forwards` }),
  } as CSSProperties;
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 size-full"
      viewBox="0 0 100 100"
    >
      <circle
        data-countdown=""
        cx="50"
        cy="50"
        r="49"
        fill="none"
        pathLength="1"
        strokeDasharray="1"
        className="stroke-accent"
        strokeWidth="1"
        transform="rotate(-90 50 50)"
        style={style}
      />
    </svg>
  );
}

interface PendingButtonsProps {
  onSend: () => void;
  onCancel: () => void;
  size?: IconButtonSize;
  circleRow?: CircleRowPlace;
}

function PendingRequestButtons({ onSend, onCancel, size = 'sm', circleRow }: PendingButtonsProps) {
  return (
    <>
      <IconButton
        label={words.sendNow}
        {...tooltipPropsOf(circleRow, {
          long: words.sendNowHint,
          short: words.circleHints.sendNow,
        })}
        size={size}
        onClick={onSend}
      >
        <SendNowIcon />
      </IconButton>
      <IconButton
        label={words.cancelRequest}
        {...tooltipPropsOf(circleRow, {
          long: words.cancelRequestHint,
          short: words.circleHints.cancelRequest,
        })}
        size={size}
        onClick={onCancel}
      >
        <CancelRequestIcon />
      </IconButton>
    </>
  );
}

function CircleRowOfPendingButtons(props: Omit<PendingButtonsProps, 'size' | 'circleRow'>) {
  const size = useCircleControlSize();
  return (
    <div
      data-window-no-drag=""
      data-pending-controls=""
      className={cx(CIRCLE_ROW, CIRCLE_BOTTOM_ROW, ICON_HALO)}
    >
      <PendingRequestButtons {...props} size={size} circleRow="bottom" />
    </div>
  );
}

export function PendingRequest({
  pending,
  destination,
  delayMs,
  reducedMotion,
  onSend,
  onCancel,
}: {
  pending: Pending;
  destination: string;
  delayMs: number;
  reducedMotion: boolean;
  onSend: () => void;
  onCancel: () => void;
}) {
  useKeysWhilePending({ pending, onSend, onCancel });
  return (
    <section
      aria-label={words.pendingTitle}
      data-pending-request=""
      className="flex flex-col gap-2 rounded-lg bg-surface px-3 py-2.5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="text-dense font-medium text-pretty wrap-break-word">{pending.text}</p>
          <p className="text-xs text-ink-muted">{destination}</p>
        </div>
        <div className="flex items-center gap-1">
          <PendingRequestButtons onSend={onSend} onCancel={onCancel} />
        </div>
      </div>
      <Countdown
        key={pending.id + pending.sendsAt}
        pending={pending}
        delayMs={delayMs}
        reducedMotion={reducedMotion}
      />
    </section>
  );
}

export function PendingRequestInTheCircle({
  pending,
  destination,
  delayMs,
  reducedMotion,
  onSend,
  onCancel,
}: {
  pending: Pending;
  destination: string;
  delayMs: number;
  reducedMotion: boolean;
  onSend: () => void;
  onCancel: () => void;
}) {
  useKeysWhilePending({ pending, onSend, onCancel });
  return (
    <>
      <Ring
        key={pending.id + pending.sendsAt}
        pending={pending}
        delayMs={delayMs}
        reducedMotion={reducedMotion}
      />
      <div data-pending-request="" className="absolute top-[16%] max-w-[70%]">
        <p
          aria-hidden="true"
          className="line-clamp-2 text-center text-xs font-medium text-ink wrap-break-word"
        >
          {pending.text}
        </p>
        <p className="sr-only">{words.pendingInTheCircle(pending.text, destination)}</p>
      </div>
      <CircleRowOfPendingButtons onSend={onSend} onCancel={onCancel} />
    </>
  );
}
