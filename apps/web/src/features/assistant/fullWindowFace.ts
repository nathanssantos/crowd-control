import type { CSSProperties } from 'react';

export type StatusText = 'shown' | 'hidden';

export const WIDTH_THE_FACE_GROWS_FROM_PX = 744;

interface FullWindowFace {
  smallestHeight: number;
  roomForTheRestOfTheWindow: number;
}

const FULL_WINDOW_FACE: Record<StatusText, FullWindowFace> = {
  shown: { smallestHeight: 144, roomForTheRestOfTheWindow: 128 },
  hidden: { smallestHeight: 188, roomForTheRestOfTheWindow: 96 },
};

export function fullWindowFaceHeightOf(statusText: StatusText): number {
  return FULL_WINDOW_FACE[statusText].smallestHeight;
}

export function fullWindowFaceStyle(statusText: StatusText): CSSProperties {
  const { smallestHeight, roomForTheRestOfTheWindow } = FULL_WINDOW_FACE[statusText];
  const widthPerHeight = WIDTH_THE_FACE_GROWS_FROM_PX / smallestHeight;
  return {
    width: '100%',
    minHeight: `${String(smallestHeight)}px`,
    aspectRatio: `${String(WIDTH_THE_FACE_GROWS_FROM_PX)} / ${String(smallestHeight)}`,
    maxWidth: `calc((100vh - ${String(roomForTheRestOfTheWindow)}px) * ${String(widthPerHeight)})`,
  };
}
