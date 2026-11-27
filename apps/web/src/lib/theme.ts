export type Theme = 'dark' | 'light';

const THEME_PARAMETER = 'theme';
const THEMES: readonly Theme[] = ['dark', 'light'];

export function themeAskedBy(search: string): Theme | null {
  const asked = new URLSearchParams(search).get(THEME_PARAMETER);
  return THEMES.find((theme) => theme === asked) ?? null;
}

export function showThemeAskedBy(search: string): void {
  const asked = themeAskedBy(search);
  if (asked !== null) document.documentElement.dataset.theme = asked;
}
