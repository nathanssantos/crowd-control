import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

const BOTTOM_TOLERANCE_PX = 48;

export interface StickToBottom {
  viewportRef: RefObject<HTMLDivElement | null>;
  contentRef: RefObject<HTMLDivElement | null>;
  atBottom: boolean;
  atTop: boolean;
  onScroll: () => void;
  jumpToEnd: () => void;
}

export function useStickToBottom(contentVersion: unknown): StickToBottom {
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const [atBottom, setAtBottom] = useState(true);
  const [atTop, setAtTop] = useState(true);

  const scrollToEnd = useCallback(() => {
    const viewport = viewportRef.current;
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
  }, []);

  useLayoutEffect(() => {
    if (pinned.current) scrollToEnd();
  }, [contentVersion, scrollToEnd]);

  useEffect(() => {
    const viewport = viewportRef.current;
    const content = contentRef.current;
    if (!viewport || !content) return undefined;
    const observer = new ResizeObserver(() => {
      if (pinned.current) scrollToEnd();
    });
    observer.observe(viewport);
    observer.observe(content);
    return () => {
      observer.disconnect();
    };
  }, [scrollToEnd]);

  const onScroll = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const distance = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
    pinned.current = distance <= BOTTOM_TOLERANCE_PX;
    setAtBottom(pinned.current);
    setAtTop(viewport.scrollTop <= 0);
  }, []);

  const jumpToEnd = useCallback(() => {
    pinned.current = true;
    setAtBottom(true);
    scrollToEnd();
  }, [scrollToEnd]);

  return { viewportRef, contentRef, atBottom, atTop, onScroll, jumpToEnd };
}
