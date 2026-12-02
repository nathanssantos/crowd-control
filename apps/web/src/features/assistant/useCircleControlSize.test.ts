import { describe, expect, it } from 'vitest';
import { circleControlSizeOf } from './useCircleControlSize.ts';

describe('the size of the controls in the circle', () => {
  it.each([120, 140, 141])(
    'at %i points three small controls would leave the safe square, so the controls are extra small',
    (side) => {
      expect(circleControlSizeOf(side)).toBe('xs');
    },
  );

  it.each([142, 160, 168, 240, 300, 480])('at %i points the controls stay small', (side) => {
    expect(circleControlSizeOf(side)).toBe('sm');
  });
});
