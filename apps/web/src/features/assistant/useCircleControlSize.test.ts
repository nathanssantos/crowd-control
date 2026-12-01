import { describe, expect, it } from 'vitest';
import { circleControlSizeOf } from './useCircleControlSize.ts';

describe('the size of the controls in the circle', () => {
  it.each([160, 168, 189])(
    'at %i points four small controls would leave the safe square, so the controls are extra small',
    (side) => {
      expect(circleControlSizeOf(side)).toBe('xs');
    },
  );

  it.each([190, 240, 300, 480])('at %i points the controls stay small, as before', (side) => {
    expect(circleControlSizeOf(side)).toBe('sm');
  });
});
