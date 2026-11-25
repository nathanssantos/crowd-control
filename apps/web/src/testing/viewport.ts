import { vi } from 'vitest';
import type { Breakpoint } from '../lib/useBreakpoint.ts';

const WIDTHS: Record<Breakpoint, string> = {
  sm: '40rem',
  md: '48rem',
  shell: '56.25rem',
  lg: '64rem',
  panel: '72rem',
};

export function stubViewportNarrowerThan(...breakpoints: Breakpoint[]): void {
  for (const [breakpoint, width] of Object.entries(WIDTHS)) {
    document.documentElement.style.setProperty(`--breakpoint-${breakpoint}`, width);
  }
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: !breakpoints.some((breakpoint) => query.includes(WIDTHS[breakpoint])),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

export function restoreViewport(): void {
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute('style');
}
