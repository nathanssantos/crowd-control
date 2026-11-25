import { useCallback, useSyncExternalStore } from 'react';

export type Breakpoint = 'sm' | 'md' | 'shell' | 'lg' | 'panel';

function mediaQueryOf(breakpoint: Breakpoint): MediaQueryList | null {
  if (typeof window.matchMedia !== 'function') return null;
  const width = getComputedStyle(document.documentElement)
    .getPropertyValue(`--breakpoint-${breakpoint}`)
    .trim();
  return width === '' ? null : window.matchMedia(`(min-width: ${width})`);
}

export function useBreakpoint(breakpoint: Breakpoint): boolean {
  const subscribe = useCallback(
    (notify: () => void) => {
      const query = mediaQueryOf(breakpoint);
      query?.addEventListener('change', notify);
      window.addEventListener('load', notify);
      return () => {
        query?.removeEventListener('change', notify);
        window.removeEventListener('load', notify);
      };
    },
    [breakpoint],
  );
  return useSyncExternalStore(subscribe, () => mediaQueryOf(breakpoint)?.matches ?? true);
}
