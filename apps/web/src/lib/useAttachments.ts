import { useCallback, useRef, useState } from 'react';
import { signalGuide } from '../guides/signals.ts';
import {
  type AttachmentRefusal,
  type PendingAttachment,
  readAsDataUrl,
  refusalFor,
} from './attachments.ts';

export interface AttachmentDraft {
  attachments: PendingAttachment[];
  refusal: AttachmentRefusal | null;
  reading: boolean;
  add: (files: File[]) => void;
  remove: (attachmentId: string) => void;
  clear: () => void;
}

export function useAttachments(): AttachmentDraft {
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [refusal, setRefusal] = useState<AttachmentRefusal | null>(null);
  const [readsInFlight, setReadsInFlight] = useState(0);
  const acceptedCount = useRef(0);
  const sequence = useRef(0);

  const read = useCallback(async (file: File, id: string) => {
    try {
      const dataUrl = await readAsDataUrl(file);
      const attachment = { id, name: file.name, mediaType: file.type, size: file.size, dataUrl };
      setAttachments((current) => [...current, attachment]);
      signalGuide('attachment-added');
    } catch {
      acceptedCount.current -= 1;
      setRefusal('unreadable');
    } finally {
      setReadsInFlight((count) => count - 1);
    }
  }, []);

  const add = useCallback(
    (files: File[]) => {
      let lastRefusal: AttachmentRefusal | null = null;
      for (const file of files) {
        const fileRefusal = refusalFor(file, acceptedCount.current);
        if (fileRefusal) {
          lastRefusal = fileRefusal;
          continue;
        }
        acceptedCount.current += 1;
        sequence.current += 1;
        setReadsInFlight((count) => count + 1);
        void read(file, `pending-${sequence.current}`);
      }
      setRefusal(lastRefusal);
    },
    [read],
  );

  const remove = useCallback((attachmentId: string) => {
    acceptedCount.current -= 1;
    setRefusal(null);
    setAttachments((current) => current.filter((attachment) => attachment.id !== attachmentId));
  }, []);

  const clear = useCallback(() => {
    acceptedCount.current = 0;
    setRefusal(null);
    setAttachments([]);
  }, []);

  return { attachments, refusal, reading: readsInFlight > 0, add, remove, clear };
}
