import { forecastOf } from '@crowd-control/core';
import { cx } from '@crowd-control/ui';
import { formatClock, formatRoughDuration } from '../../lib/format.ts';
import { useCurrentTime } from '../../lib/useNow.ts';
import { messages } from '../../messages.ts';
import { useTimings } from './timingsContext.ts';

const words = messages.timings;

export interface RunForecastProps {
  timingKey: string | null;
  startedAt: string;
  saysWhenUnmeasured?: boolean;
  className?: string;
}

export function RunForecast({
  timingKey,
  startedAt,
  saysWhenUnmeasured = false,
  className,
}: RunForecastProps) {
  const timings = useTimings();
  const now = useCurrentTime();
  const timing = timingKey === null ? undefined : timings[timingKey];
  const forecast = forecastOf(timing, startedAt, new Date(now));
  const classes = cx('text-xs tabular-nums', className);
  if (forecast === null) {
    return saysWhenUnmeasured ? (
      <span className={cx(classes, 'text-ink-muted')}>{words.unmeasured}</span>
    ) : null;
  }
  const usual = formatRoughDuration(forecast.typicalMs);
  if (forecast.overdue) return <span className={cx(classes, 'text-ink')}>{words.over(usual)}</span>;
  const clock = formatClock(forecast.endsAt);
  return (
    <span className={cx(classes, 'flex flex-wrap gap-x-1 text-ink-muted')}>
      <span>
        {words.usual(usual)}
        {clock === null ? null : <span aria-hidden="true"> ·</span>}
      </span>{' '}
      {clock === null ? null : <span>{words.endsAt(clock)}</span>}
    </span>
  );
}
