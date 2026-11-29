import { useEffect, useSyncExternalStore } from 'react';

export type Surface = 'panel' | 'tab' | 'widget-compact' | 'widget-full';

const SURFACE_PARAMETER = 'surface';
const WIDGET = 'widget';
const FULL_WIDTH = 640;
const FULL_HEIGHT = 480;
const SURFACE_ATTRIBUTE = 'data-surface';

export function asksForWidget(search: string): boolean {
  return new URLSearchParams(search).get(SURFACE_PARAMETER) === WIDGET;
}

export function surfaceOf(page: {
  widget: boolean;
  embedded: boolean;
  size: { width: number; height: number };
}): Surface {
  const { widget, embedded, size } = page;
  if (!widget) return embedded ? 'tab' : 'panel';
  return size.width >= FULL_WIDTH && size.height >= FULL_HEIGHT ? 'widget-full' : 'widget-compact';
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('resize', onChange);
  return () => {
    window.removeEventListener('resize', onChange);
  };
}

export function useSurface(): Surface {
  const widget = asksForWidget(window.location.search);
  const embedded = window.parent !== window;
  const surface = useSyncExternalStore(subscribe, () =>
    surfaceOf({ widget, embedded, size: { width: window.innerWidth, height: window.innerHeight } }),
  );
  useEffect(() => {
    document.documentElement.setAttribute(SURFACE_ATTRIBUTE, surface);
    return () => {
      document.documentElement.removeAttribute(SURFACE_ATTRIBUTE);
    };
  }, [surface]);
  return surface;
}
