import { sessionForecast, type TranscriptState } from '@crowd-control/core';
import { formatClock } from '../../lib/format.ts';
import { useCurrentTime } from '../../lib/useNow.ts';
import { messages } from '../../messages.ts';
import { useTimings } from './timingsContext.ts';

const words = messages.timings;

export function StageForecast({ transcript }: { transcript: TranscriptState }) {
  const timings = useTimings();
  const now = useCurrentTime();
  const forecast = sessionForecast(transcript, timings, new Date(now));
  const clock = forecast?.endsAt == null ? null : formatClock(forecast.endsAt);
  if (forecast === null || clock === null) return null;
  const running = forecast.measured + forecast.unmeasured;
  return (
    <span className="text-xs text-ink-muted tabular-nums">
      {forecast.overdue ? words.stageOver : words.stage(clock)}
      {forecast.unmeasured > 0 ? ` ${words.measuredOf(forecast.measured, running)}` : null}
    </span>
  );
}
