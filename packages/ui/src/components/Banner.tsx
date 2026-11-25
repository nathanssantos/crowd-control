import type { ReactNode } from 'react';
import { cx } from '../cx.ts';
import { TONE_CLASSES, type Tone } from '../tone.ts';

export interface BannerProps {
  tone: Tone;
  icon: ReactNode;
  children: ReactNode;
  action?: ReactNode;
  role?: 'status' | 'alert';
  className?: string;
}

export function Banner({ tone, icon, children, action, role, className }: BannerProps) {
  return (
    <div
      {...(role === undefined ? {} : { role })}
      className={cx(
        'flex items-start gap-2 rounded-md px-3 py-2 text-dense',
        TONE_CLASSES[tone],
        className,
      )}
    >
      <span aria-hidden="true" className="mt-0.5 inline-flex shrink-0">
        {icon}
      </span>
      <div className="min-w-0 flex-1 wrap-break-word">{children}</div>
      {action === undefined ? null : <div className="shrink-0">{action}</div>}
    </div>
  );
}
