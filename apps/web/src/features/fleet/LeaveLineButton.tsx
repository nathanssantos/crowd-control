import type { RequestView } from '@crowd-control/core';
import { Button } from '@crowd-control/ui';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { useSingleMutation } from './useSingleMutation.ts';

const NAMED_BY_AT_MOST = 80;

export function LeaveLineButton({ request }: { request: Pick<RequestView, 'id' | 'text'> }) {
  const client = useApiClient();
  const leave = useSingleMutation((requestId: string) => client.fleet.leaveLine(requestId));
  return (
    <span className="flex flex-col items-end gap-2">
      <Button
        size="sm"
        aria-label={messages.fleet.leaveLineOf(request.text.slice(0, NAMED_BY_AT_MOST))}
        disabled={leave.running}
        onClick={() => {
          leave.run(request.id);
        }}
      >
        {messages.fleet.leaveLine}
      </Button>
      {leave.failed ? (
        <FailureNotice summary={messages.fleet.leaveLineFailed} error={leave.error} />
      ) : null}
    </span>
  );
}
