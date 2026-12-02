import { isAttachedImageType } from '@crowd-control/protocol';
import { useEffect, useRef } from 'react';

const TYPING_TARGETS = 'input, textarea, select, [contenteditable="true"], [role="combobox"]';

export interface PastedFiles {
  images: File[];
  others: number;
}

export function pastedFilesOf(data: DataTransfer | null): PastedFiles {
  const files = data === null ? [] : [...data.files];
  const images = files.filter((file) => isAttachedImageType(file.type));
  return { images, others: files.length - images.length };
}

function pastedIntoATypingTarget(event: ClipboardEvent): boolean {
  return event.target instanceof Element && event.target.closest(TYPING_TARGETS) !== null;
}

export interface PastedImagesHandlers {
  onImages: (images: File[]) => void;
  onOthers: () => void;
}

export function usePastedImages(handlers: PastedImagesHandlers): void {
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (pastedIntoATypingTarget(event)) return;
      const { images, others } = pastedFilesOf(event.clipboardData);
      if (images.length === 0 && others === 0) return;
      event.preventDefault();
      if (images.length > 0) latest.current.onImages(images);
      if (others > 0) latest.current.onOthers();
    };
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('paste', onPaste);
    };
  }, []);
}
