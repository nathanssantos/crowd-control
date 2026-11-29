import { DropdownMenu } from 'radix-ui';
import { type ReactNode, useId } from 'react';
import { cx } from '../cx.ts';
import { CheckIcon } from '../icons.ts';
import { useBodyText } from '../textScale.ts';
import { OptionTag } from './OptionTag.tsx';

export interface MenuProps {
  trigger: ReactNode;
  heading: string;
  children: ReactNode;
  align?: 'start' | 'center' | 'end';
  namedByHeading?: boolean;
  onCloseAutoFocus?: (event: Event) => void;
}

export function Menu({
  trigger,
  heading,
  children,
  align = 'end',
  namedByHeading = false,
  onCloseAutoFocus,
}: MenuProps) {
  const headingId = useId();
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align={align}
          sideOffset={6}
          collisionPadding={8}
          {...(onCloseAutoFocus === undefined ? {} : { onCloseAutoFocus })}
          {...(namedByHeading ? { 'aria-labelledby': headingId } : {})}
          className={cx(
            'z-80 max-h-(--radix-dropdown-menu-content-available-height) w-80 overflow-y-auto rounded-lg',
            'max-w-(--radix-dropdown-menu-content-available-width) border border-line bg-overlay p-1',
            'text-ink shadow-lg motion-safe:animate-fade-in',
          )}
        >
          <DropdownMenu.Label
            id={headingId}
            className="px-2.5 py-2 text-xs font-semibold tracking-label text-ink-muted uppercase"
          >
            {heading}
          </DropdownMenu.Label>
          {children}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export interface MenuItemProps {
  title: string;
  description?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  onSelect: () => void;
}

export function MenuItem({ title, description, leading, trailing, onSelect }: MenuItemProps) {
  const bodyText = useBodyText();
  return (
    <DropdownMenu.Item
      onSelect={onSelect}
      className={cx(
        'flex min-h-9 items-start gap-2.5 rounded-md px-2.5 py-2 select-none max-shell:min-h-11',
        bodyText,
        'data-highlighted:bg-accent-soft data-highlighted:text-accent-ink data-highlighted:outline-none',
      )}
    >
      {leading === undefined ? null : (
        <span aria-hidden="true" className="mt-0.5 inline-flex shrink-0">
          {leading}
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium">{title}</span>
        {description === undefined ? null : (
          <span className="text-xs text-pretty opacity-80">{description}</span>
        )}
      </span>
      {trailing === undefined ? null : (
        <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-xs">{trailing}</span>
      )}
    </DropdownMenu.Item>
  );
}

export function MenuSeparator() {
  return <DropdownMenu.Separator className="my-1 h-px bg-line" />;
}

export interface MenuRadioGroupProps {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  children: ReactNode;
}

export function MenuRadioGroup({ label, value, onValueChange, children }: MenuRadioGroupProps) {
  return (
    <DropdownMenu.RadioGroup aria-label={label} value={value} onValueChange={onValueChange}>
      <DropdownMenu.Label className="px-2.5 pt-2 pb-1 text-xs font-medium text-ink-muted">
        {label}
      </DropdownMenu.Label>
      {children}
    </DropdownMenu.RadioGroup>
  );
}

export interface MenuRadioItemProps {
  value: string;
  title: string;
  description?: string;
  tag?: string;
  mono?: boolean;
  keepsMenuOpen?: boolean;
}

export function MenuRadioItem({
  value,
  title,
  description,
  tag,
  mono = false,
  keepsMenuOpen = false,
}: MenuRadioItemProps) {
  const bodyText = useBodyText();
  return (
    <DropdownMenu.RadioItem
      value={value}
      onSelect={(event) => {
        if (keepsMenuOpen) event.preventDefault();
      }}
      className={cx(
        'flex min-h-9 items-start gap-2 rounded-md px-2.5 py-1.5 select-none max-shell:min-h-11',
        bodyText,
        'data-highlighted:bg-accent-soft data-highlighted:text-accent-ink data-highlighted:outline-none',
      )}
    >
      <span aria-hidden="true" className="mt-0.5 inline-flex size-4 shrink-0 items-center">
        <DropdownMenu.ItemIndicator>
          <CheckIcon size="small" />
        </DropdownMenu.ItemIndicator>
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex flex-wrap items-center gap-x-2">
          <span className={cx('font-medium', mono && 'font-mono text-dense')}>{title}</span>
          {tag === undefined ? null : <OptionTag>{tag}</OptionTag>}
        </span>
        {description === undefined || description === '' ? null : (
          <span className="text-xs text-pretty opacity-80">{description}</span>
        )}
      </span>
    </DropdownMenu.RadioItem>
  );
}

export function MenuNote({ children }: { children: ReactNode }) {
  return <p className="px-2.5 py-2 text-xs text-ink-muted">{children}</p>;
}
