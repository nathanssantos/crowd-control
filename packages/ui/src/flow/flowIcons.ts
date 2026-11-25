import {
  CornersOutIcon as CornersOutGlyph,
  FlowArrowIcon as FlowArrowGlyph,
  LockSimpleIcon as LockSimpleGlyph,
  MagnifyingGlassMinusIcon as MagnifyingGlassMinusGlyph,
  MagnifyingGlassPlusIcon as MagnifyingGlassPlusGlyph,
  MinusCircleIcon as MinusCircleGlyph,
  PlayCircleIcon as PlayCircleGlyph,
  TicketIcon as TicketGlyph,
} from '@phosphor-icons/react';
import { createElement } from 'react';
import { Drawn, type IconProps } from '../icons.ts';

export function ReadyIcon(props: IconProps) {
  return createElement(Drawn, { glyph: PlayCircleGlyph, ...props });
}

export function BlockedIcon(props: IconProps) {
  return createElement(Drawn, { glyph: LockSimpleGlyph, ...props });
}

export function SkippedIcon(props: IconProps) {
  return createElement(Drawn, { glyph: MinusCircleGlyph, ...props });
}

export function WorkItemIcon(props: IconProps) {
  return createElement(Drawn, { glyph: TicketGlyph, ...props });
}

export function ZoomInIcon(props: IconProps) {
  return createElement(Drawn, { glyph: MagnifyingGlassPlusGlyph, ...props });
}

export function ZoomOutIcon(props: IconProps) {
  return createElement(Drawn, { glyph: MagnifyingGlassMinusGlyph, ...props });
}

export function FitIcon(props: IconProps) {
  return createElement(Drawn, { glyph: CornersOutGlyph, ...props });
}

export function FlowIcon(props: IconProps) {
  return createElement(Drawn, { glyph: FlowArrowGlyph, ...props });
}
