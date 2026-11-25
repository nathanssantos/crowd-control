import { Popover } from 'radix-ui';
import { type KeyboardEvent, type ReactNode, useId, useLayoutEffect, useRef } from 'react';
import { cx } from '../cx.ts';
import { GUIDE_LAYER_ATTRIBUTE } from '../focusRing.ts';
import {
  coachmarkPlacement,
  type CoachmarkRect,
  type CoachmarkSide,
  type CoachmarkViewport,
  cutoutOf,
} from './coachmarkPlacement.ts';

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), [tabindex="0"]';
const GUIDE_LAYER = { [GUIDE_LAYER_ATTRIBUTE]: '' };

function measurable(rect: CoachmarkRect): DOMRect {
  const edges = { right: rect.left + rect.width, bottom: rect.top + rect.height };
  const box = { ...rect, ...edges, x: rect.left, y: rect.top };
  return { ...box, toJSON: () => box };
}

function Dim({ target }: { target: CoachmarkRect | null }) {
  if (target === null) {
    return <div {...GUIDE_LAYER} className="pointer-events-auto fixed inset-0 z-60 bg-scrim" />;
  }
  const hole = cutoutOf(target);
  const holeBottom = hole.top + hole.height;
  const holeRight = hole.left + hole.width;
  const panels = [
    { top: 0, left: 0, right: 0, height: Math.max(0, hole.top) },
    { top: holeBottom, left: 0, right: 0, bottom: 0 },
    { top: hole.top, left: 0, width: Math.max(0, hole.left), height: hole.height },
    { top: hole.top, left: holeRight, right: 0, height: hole.height },
  ];
  return (
    <>
      {panels.map((panel, index) => (
        <div
          key={index}
          {...GUIDE_LAYER}
          className="pointer-events-auto fixed z-60 bg-scrim"
          style={panel}
        />
      ))}
      <div
        aria-hidden="true"
        data-guide-cutout=""
        className="pointer-events-none fixed z-60 rounded-md outline-2 outline-accent"
        style={hole}
      />
    </>
  );
}

export interface CoachmarkProps {
  target: CoachmarkRect | null;
  viewport: CoachmarkViewport;
  sheet: boolean;
  side?: CoachmarkSide;
  title: string;
  progress: string;
  children: ReactNode;
  actions: ReactNode;
  takeFocus: () => boolean;
  onEscape: () => void;
  onTabOut: (() => void) | null;
}

export function Coachmark({
  target,
  viewport,
  sheet,
  side = 'bottom',
  title,
  progress,
  children,
  actions,
  takeFocus,
  onEscape,
  onTabOut,
}: CoachmarkProps) {
  const titleId = useId();
  const bodyId = useId();
  const { anchor, docksToTop, ...placement } = coachmarkPlacement({
    target,
    viewport,
    sheet,
    side,
  });
  const anchorRect = useRef(anchor);
  const virtualAnchor = useRef({ getBoundingClientRect: () => measurable(anchorRect.current) });

  useLayoutEffect(() => {
    anchorRect.current = anchor;
  });

  const keepTabInReach = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') return;
    const focusable = [...event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = focusable.at(0);
    const last = focusable.at(-1);
    const active = document.activeElement;
    const leavesForward = !event.shiftKey && active === last;
    const leavesBackward = event.shiftKey && (active === first || active === event.currentTarget);
    if (!leavesForward && !leavesBackward) return;
    event.preventDefault();
    if (onTabOut !== null) onTabOut();
    else (leavesForward ? first : last)?.focus();
  };

  return (
    <>
      <Dim target={target} />
      <Popover.Root open>
        <Popover.Anchor virtualRef={virtualAnchor} />
        <Popover.Portal>
          <Popover.Content
            {...GUIDE_LAYER}
            {...placement}
            role="dialog"
            aria-live="off"
            aria-labelledby={titleId}
            aria-describedby={bodyId}
            tabIndex={-1}
            align="center"
            collisionPadding={sheet ? 0 : 12}
            updatePositionStrategy="always"
            onKeyDown={keepTabInReach}
            onEscapeKeyDown={(event) => {
              event.preventDefault();
              onEscape();
            }}
            onInteractOutside={(event) => {
              event.preventDefault();
            }}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              if (event.currentTarget instanceof HTMLElement && takeFocus()) {
                event.currentTarget.focus();
              }
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
            }}
            className={cx(
              'pointer-events-auto! z-70 flex flex-col gap-3 border border-line bg-overlay p-4 text-ink shadow-xl',
              'focus:outline-none motion-safe:animate-pop-in',
              sheet ? 'w-screen' : 'w-coachmark max-w-(--radix-popover-content-available-width)',
              sheet && (docksToTop ? 'rounded-b-xl' : 'rounded-t-xl'),
              !sheet && 'rounded-xl',
            )}
          >
            <div className="flex flex-col gap-1.5">
              <p className="text-xs text-ink-muted tabular-nums">{progress}</p>
              <h2 id={titleId} className="text-base font-semibold tracking-title text-balance">
                {title}
              </h2>
              <div id={bodyId} className="flex flex-col gap-2 text-sm text-pretty text-ink-muted">
                {children}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">{actions}</div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </>
  );
}
