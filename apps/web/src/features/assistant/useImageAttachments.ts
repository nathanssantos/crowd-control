import { ATTACHMENT_REFUSALS, type AttachmentRefusal } from '@crowd-control/protocol';
import { useRef, useState } from 'react';
import { ApiError } from '../../api/errors.ts';
import { useApiClient } from '../../panelContext.ts';

function refusalOf(error: unknown): AttachmentRefusal | null {
  if (!(error instanceof ApiError)) return null;
  return (ATTACHMENT_REFUSALS as readonly string[]).includes(error.code)
    ? (error.code as AttachmentRefusal)
    : null;
}

export interface Refused {
  refusal: AttachmentRefusal;
  time: number;
}

export interface ImageAttachments {
  refused: Refused | null;
  failure: unknown;
  attach: (images: readonly File[]) => void;
  refuseOthers: () => void;
  remove: (imageId: string) => void;
}

export function useImageAttachments(folder: string | null): ImageAttachments {
  const client = useApiClient();
  const queue = useRef<Promise<void>>(Promise.resolve());
  const times = useRef(0);
  const [refused, setRefused] = useState<Refused | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const refuse = (refusal: AttachmentRefusal) => {
    times.current += 1;
    setRefused({ refusal, time: times.current });
  };
  const inTurn = (call: () => Promise<unknown>) => {
    queue.current = queue.current.then(call).then(
      () => {
        setFailure(null);
      },
      (error: unknown) => {
        const refusal = refusalOf(error);
        if (refusal === null) setFailure(error);
        else refuse(refusal);
      },
    );
  };
  return {
    refused,
    failure,
    attach: (images) => {
      setRefused(null);
      for (const image of images) inTurn(() => client.assistantAttachImage(image, folder));
    },
    refuseOthers: () => {
      refuse('not_an_image');
    },
    remove: (imageId) => {
      inTurn(() => client.assistantRemoveImage(imageId, folder));
    },
  };
}
