import { describe, expect, it } from 'vitest';
import { surfaceOf } from './useSurface.ts';

const LARGE = { width: 1280, height: 800 };
const SMALL = { width: 240, height: 240 };

describe('the surface of the face', () => {
  it('a page framed by another, not asking for the native window, is a tab of VS Code', () => {
    expect(surfaceOf({ widget: false, embedded: true, size: SMALL })).toBe('tab');
  });

  it('a page on its own, in a browser, is the panel', () => {
    expect(surfaceOf({ widget: false, embedded: false, size: LARGE })).toBe('panel');
  });

  it('the native window keeps its two formats by size, framed or not', () => {
    expect(surfaceOf({ widget: true, embedded: false, size: SMALL })).toBe('widget-compact');
    expect(surfaceOf({ widget: true, embedded: true, size: LARGE })).toBe('widget-full');
  });
});
