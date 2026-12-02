import type { IconButtonSize } from '@crowd-control/ui';
import { useSyncExternalStore } from 'react';

const SMALL_CONTROL_PX = 32;
const CONTROL_GAP_PX = 2;
const CONTROLS_IN_THE_FULLEST_ROW = 3;
const FULLEST_ROW_OF_SMALL_CONTROLS_PX =
  CONTROLS_IN_THE_FULLEST_ROW * SMALL_CONTROL_PX +
  (CONTROLS_IN_THE_FULLEST_ROW - 1) * CONTROL_GAP_PX;

export function circleControlSizeOf(side: number): IconButtonSize {
  const safeSquareSide = side / Math.SQRT2;
  return safeSquareSide >= FULLEST_ROW_OF_SMALL_CONTROLS_PX ? 'sm' : 'xs';
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('resize', onChange);
  return () => {
    window.removeEventListener('resize', onChange);
  };
}

export function useCircleControlSize(): IconButtonSize {
  return useSyncExternalStore(subscribe, () =>
    circleControlSizeOf(Math.min(window.innerWidth, window.innerHeight)),
  );
}
