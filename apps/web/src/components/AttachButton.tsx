import { AttachIcon, IconButton } from '@crowd-control/ui';
import { useRef } from 'react';
import { ACCEPTED_IMAGE_TYPES } from '../lib/attachments.ts';
import { messages } from '../messages.ts';

export interface AttachButtonProps {
  onFiles: (files: File[]) => void;
  disabled?: boolean;
}

export function AttachButton({ onFiles, disabled = false }: AttachButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        hidden
        multiple
        accept={ACCEPTED_IMAGE_TYPES.join(',')}
        aria-label={messages.attachments.fileInput}
        onChange={(event) => {
          onFiles(Array.from(event.target.files ?? []));
          event.target.value = '';
        }}
      />
      <IconButton
        label={messages.attachments.attach}
        variant="outline"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
      >
        <AttachIcon size="button" />
      </IconButton>
    </>
  );
}
