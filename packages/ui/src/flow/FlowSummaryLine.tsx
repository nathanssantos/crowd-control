import type { FlowSummary } from '@crowd-control/core';
import { cx } from '../cx.ts';
import { flowSummaryParts, type FlowWords } from './flowWords.ts';

export interface FlowSummaryLineProps {
  summary: FlowSummary;
  words: FlowWords;
  className?: string;
}

export function FlowSummaryLine({ summary, words, className }: FlowSummaryLineProps) {
  const parts = flowSummaryParts(summary, words);
  if (parts.length === 0) return null;
  return <span className={cx('tabular-nums', className)}>{parts.join(' · ')}</span>;
}
