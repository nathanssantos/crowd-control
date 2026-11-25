import { Banner, Button, ProblemIcon } from '@crowd-control/ui';
import { ApiError } from '../api/errors.ts';
import { messages } from '../messages.ts';

export interface FailureNoticeProps {
  summary: string;
  error: unknown;
  onRetry?: () => void;
}

export function FailureNotice({ summary, error, onRetry }: FailureNoticeProps) {
  const retry =
    onRetry === undefined
      ? {}
      : {
          action: (
            <Button size="sm" onClick={onRetry}>
              {messages.retry}
            </Button>
          ),
        };
  return (
    <Banner tone="danger" role="alert" icon={<ProblemIcon />} {...retry}>
      <p className="font-medium">{summary}</p>
      {error instanceof ApiError ? <p className="text-xs">{error.message}</p> : null}
    </Banner>
  );
}
