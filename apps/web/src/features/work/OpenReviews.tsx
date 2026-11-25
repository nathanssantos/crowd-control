import type { Review, WorkSourceState } from '@crowd-control/protocol';
import { Badge, OutsideLinkIcon, TextLink } from '@crowd-control/ui';
import { useId } from 'react';
import { isExternalHref } from '../../lib/links.ts';
import { messages } from '../../messages.ts';
import { SourceNotice } from './SourceNotice.tsx';

function ReviewTitle({ review }: { review: Review }) {
  if (review.url === null || !isExternalHref(review.url)) {
    return <span className="font-medium wrap-break-word">{review.title}</span>;
  }
  return (
    <TextLink
      href={review.url}
      target="_blank"
      rel="noopener noreferrer"
      className="font-medium wrap-break-word"
    >
      {review.title}
      <OutsideLinkIcon size="small" />
    </TextLink>
  );
}

export interface OpenReviewsProps {
  projectName: string;
  reviews: Review[];
  source: WorkSourceState;
}

export function OpenReviews({ projectName, reviews, source }: OpenReviewsProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h3 id={headingId} className="text-sm font-semibold">
        {messages.work.reviews(projectName)}
      </h3>
      <SourceNotice name={messages.work.sources.code} source={source} />
      {source.state !== 'ok' ? null : reviews.length === 0 ? (
        <p className="text-dense text-ink-muted">{messages.work.noReviews}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-surface">
          {reviews.map((review) => (
            <li
              key={`${review.repository}#${review.number}`}
              className="flex flex-col gap-1 px-3 py-2.5 text-dense"
            >
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-mono text-xs text-ink-muted tabular-nums">
                  {messages.work.reviewNumber(review.number)}
                </span>
                <ReviewTitle review={review} />
              </span>
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
                {review.branch === null ? null : <span className="font-mono">{review.branch}</span>}
                {review.draft === true ? <Badge>{messages.work.draft}</Badge> : null}
                {review.pipeline === null ? null : (
                  <span>{messages.work.pipelines[review.pipeline] ?? review.pipeline}</span>
                )}
                {review.role === 'reviewer' ? (
                  <Badge tone="accent">{messages.work.youReview}</Badge>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
