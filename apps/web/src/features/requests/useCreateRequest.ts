import type { CreateRequestBody, CreateRequestResponse } from '@crowd-control/protocol';
import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';
import { signalGuide } from '../../guides/signals.ts';
import { useApiClient } from '../../panelContext.ts';

export interface RequestSender {
  send: (body: CreateRequestBody) => void;
  sending: boolean;
  error: unknown;
  failed: boolean;
}

export function useCreateRequest(
  onSent: (response: CreateRequestResponse, sent: CreateRequestBody) => void,
): RequestSender {
  const client = useApiClient();
  const requestInFlight = useRef(false);
  const creation = useMutation({
    mutationFn: (body: CreateRequestBody) => client.createRequest(body),
    onSuccess: (response, sent) => {
      onSent(response, sent);
      signalGuide('request-sent');
    },
    onSettled: () => {
      requestInFlight.current = false;
    },
  });

  const send = (body: CreateRequestBody) => {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    creation.mutate(body);
  };

  return { send, sending: creation.isPending, error: creation.error, failed: creation.isError };
}
