import { CloseIcon } from '../icons.ts';
import { Dialog as RadixDialog } from 'radix-ui';
import { type ComponentProps, type ReactNode, useRef } from 'react';
import { cx } from '../cx.ts';
import { GUIDE_LAYER_ATTRIBUTE, MODAL_DIALOG_ATTRIBUTE } from '../focusRing.ts';
import { IconButton } from './IconButton.tsx';
import { type TextScale, useTextScale } from '../textScale.ts';

const TITLE_TEXT: Record<TextScale, string> = {
  regular: 'text-base',
  dense: 'text-dense',
};

export type DialogSize = 'sm' | 'md' | 'lg';
export type DialogPlacement = 'center' | 'left' | 'right';

const OVERLAY_CLASSES: Record<DialogPlacement, string> = {
  center:
    'grid grid-cols-1 place-items-center overflow-y-auto p-4 max-shell:items-end max-shell:p-2',
  left: 'flex justify-start',
  right: 'flex justify-end',
};

const SIZE_CLASSES: Record<DialogSize, string> = {
  sm: 'max-w-md',
  md: 'max-w-xl',
  lg: 'max-w-3xl',
};

const PLACEMENT_CLASSES: Record<DialogPlacement, string> = {
  center: 'max-h-full w-full min-w-0 rounded-xl border border-line motion-safe:animate-pop-in',
  left: 'h-full w-sidebar max-w-full border-r border-line',
  right: 'h-full w-panel max-w-full border-l border-line',
};

function comesFromTheGuide(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(`[${GUIDE_LAYER_ATTRIBUTE}]`) !== null;
}

export interface DialogProps extends Omit<
  ComponentProps<typeof RadixDialog.Content>,
  'title' | 'asChild'
> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  titleHidden?: boolean;
  description?: string;
  closeLabel: string;
  size?: DialogSize;
  placement?: DialogPlacement;
  flush?: boolean;
  footer?: ReactNode;
}

type ContentProps = ComponentProps<typeof RadixDialog.Content>;

function useFocusReturn({
  onOpenAutoFocus,
  onCloseAutoFocus,
}: Pick<ContentProps, 'onOpenAutoFocus' | 'onCloseAutoFocus'>): Required<
  Pick<ContentProps, 'onOpenAutoFocus' | 'onCloseAutoFocus'>
> {
  const focusedBeforeOpening = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: (event) => {
      focusedBeforeOpening.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      onOpenAutoFocus?.(event);
    },
    onCloseAutoFocus: (event) => {
      onCloseAutoFocus?.(event);
      if (event.defaultPrevented) return;
      event.preventDefault();
      focusedBeforeOpening.current?.focus();
    },
  };
}

function DialogHeading({
  title,
  titleHidden,
  description,
}: Pick<DialogProps, 'title' | 'titleHidden' | 'description'>) {
  const titleText = TITLE_TEXT[useTextScale()];
  return (
    <div className={cx('flex flex-col gap-1 px-5 pt-5 pr-16', titleHidden && 'sr-only')}>
      <RadixDialog.Title className={cx('font-semibold tracking-title text-balance', titleText)}>
        {title}
      </RadixDialog.Title>
      {description === undefined ? null : (
        <RadixDialog.Description className="text-dense text-pretty text-ink-muted">
          {description}
        </RadixDialog.Description>
      )}
    </div>
  );
}

function DialogBody({ children, flush }: Pick<DialogProps, 'children' | 'flush'>) {
  if (children === null || children === undefined || children === false) {
    return <div className="h-4" />;
  }
  return (
    <div
      className={cx('relative flex min-h-0 flex-1 flex-col overflow-y-auto', !flush && 'px-5 py-4')}
    >
      {children}
    </div>
  );
}

function DialogFooter({ footer }: Pick<DialogProps, 'footer'>) {
  if (footer === undefined) return null;
  return (
    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-3">
      {footer}
    </div>
  );
}

function DialogCloseButton({ closeLabel }: Pick<DialogProps, 'closeLabel'>) {
  return (
    <RadixDialog.Close asChild>
      <IconButton label={closeLabel} tooltip={false} className="absolute top-3 right-3">
        <CloseIcon size="button" />
      </IconButton>
    </RadixDialog.Close>
  );
}

function contentClasses({
  placement,
  size,
  className,
}: {
  placement: DialogPlacement;
  size: DialogSize;
  className: string | undefined;
}): string {
  return cx(
    'relative flex min-h-0 flex-col bg-overlay text-ink shadow-xl focus:outline-none',
    PLACEMENT_CLASSES[placement],
    placement === 'center' && SIZE_CLASSES[size],
    className,
  );
}

export function Dialog({
  open,
  onOpenChange,
  title,
  titleHidden = false,
  description,
  closeLabel,
  size = 'md',
  placement = 'center',
  flush = false,
  footer,
  children,
  className,
  onOpenAutoFocus,
  onCloseAutoFocus,
  onInteractOutside,
  ...contentProps
}: DialogProps) {
  const focusReturn = useFocusReturn({ onOpenAutoFocus, onCloseAutoFocus });
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay
          className={cx(
            'fixed inset-0 z-40 bg-scrim motion-safe:animate-fade-in',
            OVERLAY_CLASSES[placement],
          )}
        >
          <RadixDialog.Content
            {...(description === undefined ? { 'aria-describedby': undefined } : {})}
            {...contentProps}
            {...{ [MODAL_DIALOG_ATTRIBUTE]: '' }}
            {...focusReturn}
            onInteractOutside={(event) => {
              if (comesFromTheGuide(event.target)) event.preventDefault();
              onInteractOutside?.(event);
            }}
            className={contentClasses({ placement, size, className })}
          >
            <DialogHeading title={title} titleHidden={titleHidden} description={description} />
            <DialogBody flush={flush}>{children}</DialogBody>
            <DialogFooter footer={footer} />
            <DialogCloseButton closeLabel={closeLabel} />
          </RadixDialog.Content>
        </RadixDialog.Overlay>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
