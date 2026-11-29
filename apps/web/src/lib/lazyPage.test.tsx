import { act, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { lazyPage } from './lazyPage.ts';

describe('a page loaded on demand', () => {
  it('shows that it is loading and then the page, without being asked twice', async () => {
    let arrive: (page: () => ReactNode) => void = (_page) => undefined;
    let asked = 0;
    const page = lazyPage(() => {
      asked += 1;
      return new Promise<() => ReactNode>((resolve) => {
        arrive = resolve;
      });
    });
    render(<page.Host />);
    expect(screen.getByRole('status')).toHaveTextContent('Carregando…');
    await act(async () => {
      arrive(() => <p>the page</p>);
      await page.load();
    });
    expect(screen.getByText('the page')).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
    expect(asked).toBe(1);
  });
});
