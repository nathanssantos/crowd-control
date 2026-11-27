import { afterEach, describe, expect, it } from 'vitest';
import { showThemeAskedBy, themeAskedBy } from './theme.ts';

afterEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
});

describe('theme asked by the address', () => {
  it('reads dark and light from the theme parameter', () => {
    expect(themeAskedBy('?theme=dark')).toBe('dark');
    expect(themeAskedBy('?project=p1&theme=light')).toBe('light');
  });

  it('ignores an address without the parameter or with another value', () => {
    expect(themeAskedBy('')).toBeNull();
    expect(themeAskedBy('?theme=sepia')).toBeNull();
  });

  it('the asked theme marks the page and is not remembered', () => {
    document.documentElement.dataset.theme = 'dark';
    showThemeAskedBy('?theme=light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(window.localStorage.getItem('crowd-control:theme')).toBeNull();
  });

  it('without a theme in the address the page keeps the one it has', () => {
    document.documentElement.dataset.theme = 'light';
    showThemeAskedBy('?theme=');
    expect(document.documentElement.dataset.theme).toBe('light');
  });
});
