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

export interface ImageAttachments {
  refusal: AttachmentRefusal | null;
  failure: unknown;
  attach: (images: readonly File[]) => void;
  refuseOthers: () => void;
}

export function useImageAttachments(folder: string | null): ImageAttachments {
  const client = useApiClient();
  const queue = useRef<Promise<void>>(Promise.resolve());
  const [refusal, setRefusal] = useState<AttachmentRefusal | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const inTurn = (call: () => Promise<unknown>) => {
    queue.current = queue.current.then(call).then(
      () => {
        setFailure(null);
      },
      (error: unknown) => {
        const refused = refusalOf(error);
        if (refused === null) setFailure(error);
        else setRefusal(refused);
      },
    );
  };
  return {
    refusal,
    failure,
    attach: (images) => {
      setRefusal(null);
      for (const image of images) inTurn(() => client.assistantAttachImage(image, folder));
    },
    refuseOthers: () => {
      setRefusal('not_an_image');
    },
  };
}
