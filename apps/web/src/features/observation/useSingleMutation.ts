import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';

export interface SingleMutation<Input> {
  run: (input: Input) => void;
  running: boolean;
  failed: boolean;
  succeeded: boolean;
  error: unknown;
}

export function useSingleMutation<Input, Output>(
  work: (input: Input) => Promise<Output>,
  onDone?: (output: Output) => void,
): SingleMutation<Input> {
  const inFlight = useRef(false);
  const mutation = useMutation({
    mutationFn: work,
    onSuccess: (output) => {
      onDone?.(output);
    },
    onSettled: () => {
      inFlight.current = false;
    },
  });
  return {
    run: (input) => {
      if (inFlight.current) return;
      inFlight.current = true;
      mutation.mutate(input);
    },
    running: mutation.isPending,
    failed: mutation.isError,
    succeeded: mutation.isSuccess,
    error: mutation.error,
  };
}
