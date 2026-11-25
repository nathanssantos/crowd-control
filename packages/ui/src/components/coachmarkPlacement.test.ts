import { describe, expect, it } from 'vitest';
import { coachmarkPlacement, cutoutOf } from './coachmarkPlacement.ts';

const viewport = { width: 1280, height: 820 };
const button = { top: 100, left: 1000, width: 120, height: 36 };

describe('where the card of a guide step goes', () => {
  it('beside a target with room around it, anchored to the cut-out, on the side asked', () => {
    const placement = coachmarkPlacement({
      target: button,
      viewport,
      sheet: false,
      side: 'bottom',
    });
    expect(placement.anchor).toEqual(cutoutOf(button));
    expect(placement.side).toBe('bottom');
    expect(placement.sideOffset).toBeGreaterThan(0);
  });

  it('the cut-out leaves the same margin on every side of the target', () => {
    expect(cutoutOf(button)).toEqual({ top: 94, left: 994, width: 132, height: 48 });
  });

  it('a target taller than the room above and below keeps the card inside the viewport', () => {
    const section = { top: -67, left: 336, width: 864, height: 1010 };
    const placement = coachmarkPlacement({
      target: section,
      viewport,
      sheet: false,
      side: 'bottom',
    });
    expect(placement.side).toBe('top');
    expect(placement.anchor.top).toBeLessThan(viewport.height);
    expect(placement.anchor.top).toBeGreaterThan(viewport.height - 100);
    expect(placement.anchor.left).toBe(768);
    expect(placement.anchor.height).toBe(0);
  });

  it('a tall target asked for the right or the left keeps that side', () => {
    const sidebar = { top: 0, left: 0, width: 256, height: 820 };
    const placement = coachmarkPlacement({
      target: sidebar,
      viewport,
      sheet: false,
      side: 'right',
    });
    expect(placement.side).toBe('right');
    expect(placement.anchor).toEqual(cutoutOf(sidebar));
  });

  it('without a target the card sits in the upper part, centred', () => {
    const placement = coachmarkPlacement({ target: null, viewport, sheet: false, side: 'bottom' });
    expect(placement.anchor.left).toBe(640);
    expect(placement.anchor.top).toBeGreaterThan(0);
    expect(placement.anchor.top).toBeLessThan(viewport.height / 2);
  });

  it('as a sheet it docks to the bottom, and to the top when the target is in the lower half', () => {
    const phone = { width: 390, height: 820 };
    const upper = coachmarkPlacement({
      target: { top: 80, left: 20, width: 200, height: 44 },
      viewport: phone,
      sheet: true,
      side: 'bottom',
    });
    const lower = coachmarkPlacement({
      target: { top: 700, left: 20, width: 200, height: 44 },
      viewport: phone,
      sheet: true,
      side: 'bottom',
    });
    expect(upper).toMatchObject({ docksToTop: false, side: 'top', anchor: { top: 820 } });
    expect(lower).toMatchObject({ docksToTop: true, side: 'bottom', anchor: { top: 0 } });
  });

  it('a sheet without a target docks to the bottom', () => {
    const placement = coachmarkPlacement({
      target: null,
      viewport: { width: 390, height: 820 },
      sheet: true,
      side: 'bottom',
    });
    expect(placement.docksToTop).toBe(false);
  });
});
