import type { Timings, TranscriptState } from '@crowd-control/core';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { retryOnlyWhenTheServiceDidNotAnswer } from '../../lib/apiFailure.ts';
import { useApiClient } from '../../panelContext.ts';

const FRESH_FOR_MS = 1000 * 60; // 1 min
const NO_TIMINGS: Timings = {};

function runsEnded(transcript: TranscriptState): number {
  return [...Object.values(transcript.agents), ...Object.values(transcript.background)].filter(
    (run) => run.finishedAt !== null,
  ).length;
}

export function useProjectTimings(
  projectId: string | null,
  transcript: TranscriptState | null,
): Timings {
  const client = useApiClient();
  const { data, refetch } = useQuery({
    queryKey: ['timings', projectId],
    queryFn: () => client.timings(projectId ?? ''),
    enabled: projectId !== null,
    staleTime: FRESH_FOR_MS,
    retry: retryOnlyWhenTheServiceDidNotAnswer,
  });
  const ended = transcript === null ? null : runsEnded(transcript);
  const endedBefore = useRef<number | null>(null);

  useEffect(() => {
    if (ended === null) return;
    const before = endedBefore.current;
    endedBefore.current = ended;
    if (before !== null && ended > before) void refetch();
  }, [ended, refetch]);

  return data ?? NO_TIMINGS;
}
