import type { ReactNode } from 'react';
import { cx } from '../cx.ts';
import { IconScope } from '../icons.ts';
import { useBodyText } from '../textScale.ts';

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  const bodyText = useBodyText();
  return (
    <div
      className={cx('flex flex-col items-center gap-2 rounded-lg px-6 py-8 text-center', className)}
    >
      {icon === undefined ? null : (
        <span aria-hidden="true" className="inline-flex text-ink-muted">
          <IconScope size="illustration">{icon}</IconScope>
        </span>
      )}
      <p className={cx('font-medium text-ink', bodyText)}>{title}</p>
      {description === undefined ? null : (
        <p className="max-w-md text-dense text-pretty text-ink-muted">{description}</p>
      )}
      {action === undefined ? null : <div className="pt-2">{action}</div>}
    </div>
  );
}
