import { type RefCallback, useCallback, useEffect, useState } from 'react';

const SETTLE_MS = 120;

export function useMeasuredHeight<T extends HTMLElement>(): [RefCallback<T>, number] {
  const [element, setElement] = useState<T | null>(null);
  const [height, setHeight] = useState(0);
  const measured = useCallback((node: T | null) => {
    setElement(node);
    setHeight(node === null ? 0 : node.getBoundingClientRect().height);
  }, []);
  useEffect(() => {
    if (element === null) return undefined;
    let settling: ReturnType<typeof setTimeout> | undefined;
    const observer = new ResizeObserver(() => {
      clearTimeout(settling);
      settling = setTimeout(() => {
        const now = element.getBoundingClientRect().height;
        setHeight((before) => (before === now ? before : now));
      }, SETTLE_MS);
    });
    observer.observe(element);
    return () => {
      clearTimeout(settling);
      observer.disconnect();
    };
  }, [element]);
  return [measured, height];
}
