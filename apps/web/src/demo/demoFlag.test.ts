import { afterEach, describe, expect, it } from 'vitest';
import { demoPaceMs, demoRequested } from './demoFlag.ts';

afterEach(() => {
  window.sessionStorage.clear();
});

describe('demo flag', () => {
  it('an address with demo=1 asks for the demo', () => {
    expect(demoRequested('?demo=1')).toBe(true);
  });

  it('an address without the flag does not ask for the demo', () => {
    expect(demoRequested('')).toBe(false);
  });

  it('a tab that entered the demo stays in it after the flag leaves the address', () => {
    demoRequested('?demo=1');
    expect(demoRequested('')).toBe(true);
  });

  it('demo=0 takes the tab out of the demo', () => {
    demoRequested('?demo=1');
    expect(demoRequested('?demo=0')).toBe(false);
    expect(demoRequested('')).toBe(false);
  });

  it('the pace comes from the address when it is a duration', () => {
    expect(demoPaceMs('?demo=1&pace=20')).toBe(20);
    expect(demoPaceMs('?demo=1&pace=0')).toBe(0);
  });

  it('a missing or invalid pace leaves the default', () => {
    expect(demoPaceMs('?demo=1')).toBeNull();
    expect(demoPaceMs('?demo=1&pace=fast')).toBeNull();
    expect(demoPaceMs('?demo=1&pace=-5')).toBeNull();
  });
});
