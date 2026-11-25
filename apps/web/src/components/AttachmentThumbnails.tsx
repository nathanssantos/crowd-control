import type { Attachment } from '@crowd-control/protocol';
import { AttachIcon, Badge, cx, Dialog, FOCUS_RING } from '@crowd-control/ui';
import { useState } from 'react';
import { messages } from '../messages.ts';
import { useApiClient } from '../panelContext.ts';

const IMAGE_MEDIA_TYPE = 'image/';

export interface AttachmentThumbnailsProps {
  attachments: Attachment[];
}

export function AttachmentThumbnails({ attachments }: AttachmentThumbnailsProps) {
  const client = useApiClient();
  const [enlarged, setEnlarged] = useState<Attachment | null>(null);
  if (attachments.length === 0) return null;
  return (
    <>
      <ul aria-label={messages.attachments.listLabel} className="flex flex-wrap gap-2">
        {attachments.map((attachment) => (
          <li key={attachment.id}>
            {attachment.mediaType.startsWith(IMAGE_MEDIA_TYPE) ? (
              <button
                type="button"
                aria-label={messages.attachments.openLarger(attachment.name)}
                className={cx('inline-flex items-center justify-center rounded-md', FOCUS_RING)}
                onClick={() => {
                  setEnlarged(attachment);
                }}
              >
                <img
                  src={client.attachmentUrl(attachment.id)}
                  alt=""
                  className="size-thumbnail rounded-md border border-line bg-surface object-cover transition-opacity duration-150 hover:opacity-85"
                />
              </button>
            ) : (
              <Badge>
                <AttachIcon size="small" />
                {attachment.name}
              </Badge>
            )}
          </li>
        ))}
      </ul>
      {enlarged === null ? null : (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setEnlarged(null);
          }}
          title={enlarged.name}
          closeLabel={messages.close}
          size="lg"
        >
          <img
            src={client.attachmentUrl(enlarged.id)}
            alt={enlarged.name}
            className="mx-auto max-h-full max-w-full rounded-md object-contain"
          />
        </Dialog>
      )}
    </>
  );
}
