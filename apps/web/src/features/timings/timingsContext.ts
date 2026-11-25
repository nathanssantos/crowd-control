import type { Timings } from '@crowd-control/core';
import { createContext, useContext } from 'react';

const NO_TIMINGS: Timings = {};

export const TimingsContext = createContext<Timings>(NO_TIMINGS);

export function useTimings(): Timings {
  return useContext(TimingsContext);
}
