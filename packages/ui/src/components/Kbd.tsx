import type { ReactNode } from 'react';
import { cx } from '../cx.ts';

export type KbdTone = 'default' | 'inherit';

const TONE_CLASSES: Record<KbdTone, string> = {
  default: 'border-line-strong bg-raised text-ink-muted',
  inherit: 'border-current bg-transparent text-current',
};

export interface KbdProps {
  children: ReactNode;
  tone?: KbdTone;
}

export function Kbd({ children, tone = 'default' }: KbdProps) {
  return (
    <kbd
      className={cx(
        'inline-flex min-w-5 items-center justify-center rounded-sm border px-1 font-mono text-xs leading-5',
        TONE_CLASSES[tone],
      )}
    >
      {children}
    </kbd>
  );
}
