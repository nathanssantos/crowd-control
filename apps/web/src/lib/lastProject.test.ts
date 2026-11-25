import { afterEach, describe, expect, it, vi } from 'vitest';
import { readLastProjectId, rememberLastProjectId } from './lastProject.ts';

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('last project used', () => {
  it('a remembered project is read back', () => {
    rememberLastProjectId('p1');
    expect(readLastProjectId()).toBe('p1');
  });

  it('nothing remembered reads as no project', () => {
    expect(readLastProjectId()).toBeNull();
  });

  it('a browser that blocks storage reads as no project instead of failing', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    expect(readLastProjectId()).toBeNull();
  });

  it('a browser that blocks storage ignores what it is asked to remember', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(() => {
      rememberLastProjectId('p1');
    }).not.toThrow();
  });
});
