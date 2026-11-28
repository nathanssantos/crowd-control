import { useEffect, useSyncExternalStore } from 'react';

export type Surface = 'panel' | 'widget-compact' | 'widget-full';

const SURFACE_PARAMETER = 'surface';
const WIDGET = 'widget';
const FULL_WIDTH = 640;
const FULL_HEIGHT = 480;
const SURFACE_ATTRIBUTE = 'data-surface';

export function asksForWidget(search: string): boolean {
  return new URLSearchParams(search).get(SURFACE_PARAMETER) === WIDGET;
}

export function surfaceOf(widget: boolean, size: { width: number; height: number }): Surface {
  if (!widget) return 'panel';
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
  const surface = useSyncExternalStore(subscribe, () =>
    surfaceOf(widget, { width: window.innerWidth, height: window.innerHeight }),
  );
  useEffect(() => {
    document.documentElement.setAttribute(SURFACE_ATTRIBUTE, surface);
    return () => {
      document.documentElement.removeAttribute(SURFACE_ATTRIBUTE);
    };
  }, [surface]);
  return surface;
}
