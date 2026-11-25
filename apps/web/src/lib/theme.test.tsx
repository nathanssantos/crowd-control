import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThemeToggle } from '../components/ThemeToggle.tsx';
import { onGuideSignal } from '../guides/signals.ts';
import { applyTheme, storedTheme } from './theme.ts';

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
});

describe('theme of the panel', () => {
  it('is dark until the person chooses', () => {
    expect(storedTheme()).toBe('dark');
    render(<ThemeToggle />);
    expect(screen.getByRole('button', { name: 'Usar o tema claro' })).toBeInTheDocument();
  });

  it('the toggle switches to light, marks the page and remembers the choice', async () => {
    render(<ThemeToggle />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Usar o tema claro' }));
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(window.localStorage.getItem('crowd-control:theme')).toBe('light');
    expect(storedTheme()).toBe('light');
    expect(screen.getByRole('button', { name: 'Usar o tema escuro' })).toBeInTheDocument();
  });

  it('the toggle switches back to dark', async () => {
    applyTheme('light');
    render(<ThemeToggle />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Usar o tema escuro' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(window.localStorage.getItem('crowd-control:theme')).toBe('dark');
  });

  it('a browser that blocks storage still switches the theme of the page', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    applyTheme('light');
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('a browser that blocks storage reads as dark', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    expect(storedTheme()).toBe('dark');
  });

  it('switching the theme tells the guides', async () => {
    const heard: string[] = [];
    const stop = onGuideSignal((signal) => heard.push(signal));
    render(<ThemeToggle />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Usar o tema claro' }));
    stop();
    expect(heard).toEqual(['theme-changed']);
  });
});
