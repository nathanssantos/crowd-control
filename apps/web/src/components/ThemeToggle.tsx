import { ThemeDarkIcon, IconButton, ThemeLightIcon } from '@crowd-control/ui';
import { signalGuide } from '../guides/signals.ts';
import { applyTheme, useTheme } from '../lib/theme.ts';
import { messages } from '../messages.ts';

export function ThemeToggle() {
  const theme = useTheme();
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <IconButton
      label={theme === 'dark' ? messages.theme.useLight : messages.theme.useDark}
      data-tour="theme-toggle"
      onClick={() => {
        applyTheme(next);
        signalGuide('theme-changed');
      }}
    >
      {theme === 'dark' ? <ThemeLightIcon size="header" /> : <ThemeDarkIcon size="header" />}
    </IconButton>
  );
}
