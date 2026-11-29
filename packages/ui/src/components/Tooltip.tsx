import { Tooltip as RadixTooltip } from 'radix-ui';
import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from 'react';

const OPEN_DELAY_MS = 300;

export interface TooltipProps {
  content: ReactNode;
  children: ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
  disabled?: boolean;
}

export function Tooltip({ content, children, side = 'top', disabled = false }: TooltipProps) {
  const [open, setOpen] = useState(false);
  const opening = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopOpening = () => {
    if (opening.current !== null) clearTimeout(opening.current);
    opening.current = null;
  };
  useEffect(() => stopOpening, []);
  const relayedEnter = (event: PointerEvent) => {
    if (event.isTrusted) return;
    stopOpening();
    opening.current = setTimeout(() => {
      setOpen(true);
    }, OPEN_DELAY_MS);
  };
  const relayedLeave = (event: PointerEvent) => {
    if (event.isTrusted) return;
    stopOpening();
    setOpen(false);
  };
  return (
    <RadixTooltip.Provider delayDuration={OPEN_DELAY_MS}>
      <RadixTooltip.Root open={open && !disabled} onOpenChange={setOpen}>
        <RadixTooltip.Trigger asChild onPointerEnter={relayedEnter} onPointerLeave={relayedLeave}>
          {children}
        </RadixTooltip.Trigger>
        <RadixTooltip.Portal>
          <RadixTooltip.Content
            side={side}
            sideOffset={6}
            collisionPadding={8}
            className="z-80 max-w-xs rounded-sm bg-ink px-2 py-1 text-xs wrap-break-word text-canvas shadow-md motion-safe:animate-fade-in"
          >
            {content}
          </RadixTooltip.Content>
        </RadixTooltip.Portal>
      </RadixTooltip.Root>
    </RadixTooltip.Provider>
  );
}
