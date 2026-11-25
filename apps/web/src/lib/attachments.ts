import {
  type AttachmentUpload,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_REQUEST,
} from '@crowd-control/protocol';

export const ACCEPTED_IMAGE_TYPES: readonly string[] = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
];

export const MAX_ATTACHMENT_MEGABYTES = MAX_ATTACHMENT_BYTES / (1024 * 1024);

export type AttachmentRefusal = 'unsupported_type' | 'too_large' | 'too_many' | 'unreadable';

export interface PendingAttachment {
  id: string;
  name: string;
  mediaType: string;
  size: number;
  dataUrl: string;
}

export function refusalFor(
  file: Pick<File, 'type' | 'size'>,
  acceptedCount: number,
): AttachmentRefusal | null {
  if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) return 'unsupported_type';
  if (file.size > MAX_ATTACHMENT_BYTES) return 'too_large';
  if (acceptedCount >= MAX_ATTACHMENTS_PER_REQUEST) return 'too_many';
  return null;
}

export function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('file was not read as a data url'));
    });
    reader.addEventListener('error', () => {
      reject(reader.error ?? new Error('file could not be read'));
    });
    reader.readAsDataURL(file);
  });
}

export function toUpload(attachment: PendingAttachment): AttachmentUpload {
  return {
    name: attachment.name,
    mediaType: attachment.mediaType,
    dataBase64: attachment.dataUrl.slice(attachment.dataUrl.indexOf(',') + 1),
  };
}

export function imageFilesOf(transfer: DataTransfer | null): File[] {
  return transfer ? Array.from(transfer.files) : [];
}
