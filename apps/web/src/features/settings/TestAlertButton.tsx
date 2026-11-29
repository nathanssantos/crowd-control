import { Button } from '@crowd-control/ui';
import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';

export function TestAlertButton() {
  const client = useApiClient();
  const requestInFlight = useRef(false);
  const test = useMutation({
    mutationFn: () => client.testAlert(),
    onSettled: () => {
      requestInFlight.current = false;
    },
  });
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        disabled={test.isPending}
        onClick={() => {
          if (requestInFlight.current) return;
          requestInFlight.current = true;
          test.mutate();
        }}
      >
        {messages.settings.testAlert}
      </Button>
      {test.isSuccess ? (
        <span role="status" className="text-xs text-ink-muted">
          {messages.settings.testAlertSent}
        </span>
      ) : null}
      {test.isError ? (
        <span role="alert" className="text-xs text-danger-ink">
          {messages.settings.testAlertFailed}
        </span>
      ) : null}
    </div>
  );
}
