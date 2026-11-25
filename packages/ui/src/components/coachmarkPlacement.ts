export interface CoachmarkRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface CoachmarkViewport {
  width: number;
  height: number;
}

export type CoachmarkSide = 'top' | 'right' | 'bottom' | 'left';

export interface CoachmarkPlacement {
  anchor: CoachmarkRect;
  side: CoachmarkSide;
  sideOffset: number;
  docksToTop: boolean;
}

const CUTOUT_PADDING_PX = 6;
const CENTERED_ANCHOR_HEIGHT_RATIO = 0.28;
const TARGET_GAP_PX = 10;
const ROOM_FOR_THE_CARD_PX = 260;
const VIEWPORT_EDGE_GAP_PX = 16;

export function cutoutOf(target: CoachmarkRect): CoachmarkRect {
  return {
    top: target.top - CUTOUT_PADDING_PX,
    left: target.left - CUTOUT_PADDING_PX,
    width: target.width + CUTOUT_PADDING_PX * 2,
    height: target.height + CUTOUT_PADDING_PX * 2,
  };
}

function point(top: number, left: number): CoachmarkRect {
  return { top, left, width: 0, height: 0 };
}

function leavesNoRoomAboveOrBelow(target: CoachmarkRect, viewport: CoachmarkViewport): boolean {
  const roomAbove = target.top;
  const roomBelow = viewport.height - (target.top + target.height);
  return Math.max(roomAbove, roomBelow) < ROOM_FOR_THE_CARD_PX;
}

export interface PlacementRequest {
  target: CoachmarkRect | null;
  viewport: CoachmarkViewport;
  sheet: boolean;
  side: CoachmarkSide;
}

export function coachmarkPlacement({
  target,
  viewport,
  sheet,
  side,
}: PlacementRequest): CoachmarkPlacement {
  const middle = viewport.width / 2;
  if (sheet) {
    const docksToTop = target !== null && target.top + target.height / 2 > viewport.height / 2;
    return {
      anchor: point(docksToTop ? 0 : viewport.height, middle),
      side: docksToTop ? 'bottom' : 'top',
      sideOffset: 0,
      docksToTop,
    };
  }
  if (target === null) {
    return {
      anchor: point(viewport.height * CENTERED_ANCHOR_HEIGHT_RATIO, middle),
      side: 'bottom',
      sideOffset: 0,
      docksToTop: false,
    };
  }
  const stacksVertically = side === 'top' || side === 'bottom';
  if (stacksVertically && leavesNoRoomAboveOrBelow(target, viewport)) {
    const visibleLeft = Math.max(0, target.left);
    const visibleRight = Math.min(viewport.width, target.left + target.width);
    return {
      anchor: point(viewport.height - VIEWPORT_EDGE_GAP_PX, (visibleLeft + visibleRight) / 2),
      side: 'top',
      sideOffset: 0,
      docksToTop: false,
    };
  }
  return { anchor: cutoutOf(target), side, sideOffset: TARGET_GAP_PX, docksToTop: false };
}
