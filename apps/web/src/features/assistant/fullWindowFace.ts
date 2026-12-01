import type { CSSProperties } from 'react';

export type StatusText = 'shown' | 'hidden';

interface FullWindowFace {
  smallestHeight: number;
  roomForTheRestOfTheWindow: number;
}

const FULL_WINDOW_FACE: Record<StatusText, FullWindowFace> = {
  shown: { smallestHeight: 144, roomForTheRestOfTheWindow: 128 },
  hidden: { smallestHeight: 188, roomForTheRestOfTheWindow: 96 },
};

export function fullWindowFaceSmallestSideOf(statusText: StatusText): number {
  return FULL_WINDOW_FACE[statusText].smallestHeight;
}

export function fullWindowFaceStyle(
  statusText: StatusText,
  belowTheControls: number,
): CSSProperties {
  const { smallestHeight, roomForTheRestOfTheWindow } = FULL_WINDOW_FACE[statusText];
  const room = roomForTheRestOfTheWindow + Math.max(0, belowTheControls);
  return {
    width: '100%',
    aspectRatio: '1 / 1',
    minHeight: `${String(smallestHeight)}px`,
    maxHeight: `calc(100vh - ${String(room)}px)`,
  };
}
