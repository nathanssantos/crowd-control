import { cx } from '@crowd-control/ui';
import { activityText } from '../lib/activityText.ts';
import { usePanelStore } from '../panelContext.ts';

export interface SessionActivityTextProps {
  sessionId: string;
  className?: string;
}

export function SessionActivityText({ sessionId, className }: SessionActivityTextProps) {
  const latest = usePanelStore((state) => state.activity[sessionId]?.latest ?? null);
  if (latest === null) return null;
  return (
    <span className={cx('min-w-0 truncate text-xs text-ink-muted tabular-nums', className)}>
      {activityText(latest)}
    </span>
  );
}
