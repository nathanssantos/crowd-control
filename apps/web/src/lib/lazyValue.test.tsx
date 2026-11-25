import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { lazyValue } from './lazyValue.ts';

describe('a value loaded on demand', () => {
  it('is asked for only when a component first needs it, and once', async () => {
    const importer = vi.fn<() => Promise<string>>().mockResolvedValue('arrived');
    const lazy = lazyValue(importer);
    function Reader() {
      return <p>{lazy.useValue() ?? 'not yet'}</p>;
    }
    expect(importer).not.toHaveBeenCalled();
    render(
      <>
        <Reader />
        <Reader />
      </>,
    );
    expect(screen.getAllByText('not yet')).toHaveLength(2);
    expect(await screen.findAllByText('arrived')).toHaveLength(2);
    expect(importer).toHaveBeenCalledTimes(1);
  });

  it('a value loaded ahead is there on the first render', async () => {
    const lazy = lazyValue(() => Promise.resolve('ready'));
    await lazy.load();
    function Reader() {
      return <p>{lazy.useValue()}</p>;
    }
    render(<Reader />);
    expect(screen.getByText('ready')).toBeInTheDocument();
  });
});
