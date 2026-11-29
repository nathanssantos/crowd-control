import { describe, expect, it, vi } from 'vitest';
import { takeEmbedToken, tokenInFragment } from './embedToken.ts';

function memoryStorage(): Storage {
  const kept = new Map<string, string>();
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => {
      kept.set(key, value);
    },
  } as unknown as Storage;
}

function page(hash: string, sessionStorage: Storage = memoryStorage()) {
  const replaceState = vi.fn<History['replaceState']>();
  return {
    location: { hash, pathname: '/projects/p1/loops/epic-9', search: '?theme=dark' } as Location,
    history: { state: { keep: true }, replaceState } as unknown as History,
    sessionStorage,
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

  it('survives a reload of the frame, when the address no longer has it', () => {
    const storage = memoryStorage();
    expect(takeEmbedToken(page('#token=abc-123', storage))).toBe('abc-123');
    expect(takeEmbedToken(page('', storage))).toBe('abc-123');
  });

  it('a new token in the address replaces the one kept', () => {
    const storage = memoryStorage();
    takeEmbedToken(page('#token=old', storage));
    expect(takeEmbedToken(page('#token=new', storage))).toBe('new');
    expect(takeEmbedToken(page('', storage))).toBe('new');
  });

  it('a storage the browser refuses leaves only the token of the address', () => {
    const refusing = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    } as unknown as Storage;
    expect(takeEmbedToken(page('#token=abc-123', refusing))).toBe('abc-123');
    expect(takeEmbedToken(page('', refusing))).toBeNull();
  });

  it('changes nothing in a page opened in a browser, without a fragment', () => {
    const browser = page('');
    expect(takeEmbedToken(browser)).toBeNull();
    expect(browser.replaceState).not.toHaveBeenCalled();
  });
});
