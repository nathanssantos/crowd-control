import { Tooltip as RadixTooltip } from 'radix-ui';
import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { cx } from '../cx.ts';

const OPEN_DELAY_MS = 300;
const BESIDE_OFFSET_PX = 6;

export type TooltipPlacement = 'beside' | 'over';

export interface TooltipProps {
  content: ReactNode;
  children: ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
  disabled?: boolean;
  placement?: TooltipPlacement;
}

function halfHeightOf(element: HTMLElement | null): number {
  return element === null ? 0 : element.getBoundingClientRect().height / 2;
}

function useTooltipOpening(over: boolean) {
  const [open, setOpen] = useState(false);
  const [triggerHalfHeight, setTriggerHalfHeight] = useState(0);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const opening = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopOpening = () => {
    if (opening.current !== null) clearTimeout(opening.current);
    opening.current = null;
  };
  useEffect(() => stopOpening, []);
  const show = (next: boolean) => {
    if (next && over) setTriggerHalfHeight(halfHeightOf(trigger.current));
    setOpen(next);
  };
  const relayedEnter = (event: PointerEvent) => {
    if (event.isTrusted) return;
    stopOpening();
    opening.current = setTimeout(() => {
      show(true);
    }, OPEN_DELAY_MS);
  };
  const relayedLeave = (event: PointerEvent) => {
    if (event.isTrusted) return;
    stopOpening();
    setOpen(false);
  };
  return { open, show, trigger, triggerHalfHeight, relayedEnter, relayedLeave };
}

export function Tooltip({
  content,
  children,
  side = 'top',
  disabled = false,
  placement = 'beside',
}: TooltipProps) {
  const over = placement === 'over';
  const { open, show, trigger, triggerHalfHeight, relayedEnter, relayedLeave } =
    useTooltipOpening(over);
  return (
    <RadixTooltip.Provider delayDuration={OPEN_DELAY_MS}>
      <RadixTooltip.Root open={open && !disabled} onOpenChange={show}>
        <RadixTooltip.Trigger
          asChild
          ref={trigger}
          onPointerEnter={relayedEnter}
          onPointerLeave={relayedLeave}
        >
          {children}
        </RadixTooltip.Trigger>
        <RadixTooltip.Portal>
          <RadixTooltip.Content
            side={over ? 'top' : side}
            sideOffset={over ? -triggerHalfHeight : BESIDE_OFFSET_PX}
            collisionPadding={8}
            data-tooltip-placement={placement}
            className={cx(
              'z-80 max-w-xs rounded-sm bg-ink px-2 py-1 text-xs wrap-break-word text-canvas shadow-md motion-safe:animate-fade-in',
              over && 'pointer-events-none translate-y-1/2',
            )}
          >
            {content}
          </RadixTooltip.Content>
        </RadixTooltip.Portal>
      </RadixTooltip.Root>
    </RadixTooltip.Provider>
  );
}
