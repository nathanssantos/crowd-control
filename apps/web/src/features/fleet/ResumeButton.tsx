import type { SessionSummary } from '@crowd-control/core';
import { Button, ResumeIcon } from '@crowd-control/ui';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { useSingleMutation } from './useSingleMutation.ts';

export interface ResumeButtonProps {
  session: Pick<SessionSummary, 'id' | 'title'>;
  onResumed?: (sessionId: string) => void;
}

export function ResumeButton({ session, onResumed }: ResumeButtonProps) {
  const client = useApiClient();
  const resume = useSingleMutation(
    (sessionId: string) => client.fleet.resumeSession(sessionId),
    (response) => {
      onResumed?.(response.sessionId);
    },
  );
  return (
    <span className="flex flex-col items-end gap-2">
      <Button
        size="sm"
        aria-label={messages.fleet.resumeOf(session.title)}
        disabled={resume.running}
        onClick={() => {
          resume.run(session.id);
        }}
      >
        <ResumeIcon size="small" />
        {resume.running ? messages.fleet.resuming : messages.fleet.resume}
      </Button>
      {resume.failed ? (
        <FailureNotice summary={messages.fleet.resumeFailed} error={resume.error} />
      ) : null}
    </span>
  );
}
