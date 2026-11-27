import { describe, expect, it, vi } from 'vitest';
import { takeEmbedToken, tokenInFragment } from './embedToken.ts';

function page(hash: string) {
  const replaceState = vi.fn<History['replaceState']>();
  return {
    location: { hash, pathname: '/projects/p1/loops/epic-9', search: '?theme=dark' } as Location,
    history: { state: { keep: true }, replaceState } as unknown as History,
    replaceState,
  };
}

describe('the token an embedding hands over in the fragment', () => {
  it('is read from the fragment, never from the query', () => {
    expect(tokenInFragment('#token=abc-123')).toBe('abc-123');
    expect(tokenInFragment('#theme=dark&token=a%2Bb')).toBe('a+b');
    expect(tokenInFragment('')).toBeNull();
    expect(tokenInFragment('#token=')).toBeNull();
    expect(tokenInFragment('#other=1')).toBeNull();
  });

  it('leaves the address as soon as it is read, keeping the path and the theme', () => {
    const embedded = page('#token=abc-123');
    expect(takeEmbedToken(embedded)).toBe('abc-123');
    expect(embedded.replaceState).toHaveBeenCalledWith(
      { keep: true },
      '',
      '/projects/p1/loops/epic-9?theme=dark',
    );
  });

  it('changes nothing in a page opened in a browser, without a fragment', () => {
    const browser = page('');
    expect(takeEmbedToken(browser)).toBeNull();
    expect(browser.replaceState).not.toHaveBeenCalled();
  });
});
