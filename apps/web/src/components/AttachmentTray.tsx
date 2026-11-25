import { CloseIcon, IconButton, ProblemIcon } from '@crowd-control/ui';
import { type AttachmentRefusal, MAX_ATTACHMENT_MEGABYTES } from '../lib/attachments.ts';
import type { AttachmentDraft } from '../lib/useAttachments.ts';
import { messages } from '../messages.ts';
import { MAX_ATTACHMENTS_PER_REQUEST } from '@crowd-control/protocol';

function refusalMessage(refusal: AttachmentRefusal): string {
  switch (refusal) {
    case 'unsupported_type':
      return messages.attachments.unsupportedType;
    case 'too_large':
      return messages.attachments.tooLarge(MAX_ATTACHMENT_MEGABYTES);
    case 'too_many':
      return messages.attachments.tooMany(MAX_ATTACHMENTS_PER_REQUEST);
    case 'unreadable':
      return messages.attachments.unreadable;
  }
}

export interface AttachmentTrayProps {
  draft: AttachmentDraft;
}

export function AttachmentTray({ draft }: AttachmentTrayProps) {
  const { attachments, refusal, reading, remove } = draft;
  if (attachments.length === 0 && refusal === null && !reading) return null;
  return (
    <div className="flex flex-col gap-2">
      {attachments.length > 0 ? (
        <ul aria-label={messages.attachments.listLabel} className="flex flex-wrap gap-3 pt-2">
          {attachments.map((attachment) => (
            <li key={attachment.id} className="relative">
              <img
                src={attachment.dataUrl}
                alt={attachment.name}
                className="size-thumbnail rounded-md border border-line object-cover"
              />
              <IconButton
                label={messages.attachments.remove(attachment.name)}
                size="sm"
                variant="outline"
                tooltip={false}
                className="absolute -top-2 -right-2 rounded-full"
                onClick={() => {
                  remove(attachment.id);
                }}
              >
                <CloseIcon />
              </IconButton>
            </li>
          ))}
        </ul>
      ) : null}
      {reading ? <p className="text-xs text-ink-muted">{messages.attachments.reading}</p> : null}
      {refusal === null ? null : (
        <p role="alert" className="flex items-center gap-1.5 text-sm text-danger-ink">
          <ProblemIcon />
          {refusalMessage(refusal)}
        </p>
      )}
    </div>
  );
}
