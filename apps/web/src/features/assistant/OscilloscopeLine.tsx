import type { AssistantState, LevelsFrame } from '@crowd-control/protocol';
import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import { lookOf } from './faceMotion.ts';
import { startFace } from './faceRenderer.ts';

export interface OscilloscopeLineProps {
  state: AssistantState;
  levels: RefObject<LevelsFrame | null>;
  reducedMotion: boolean;
  lineColor: string;
}

export function OscilloscopeLine({
  state,
  levels,
  reducedMotion,
  lineColor,
}: OscilloscopeLineProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const look = useRef(lookOf(state));
  const reduced = useRef(reducedMotion);

  useEffect(() => {
    look.current = lookOf(state);
    reduced.current = reducedMotion;
  }, [state, reducedMotion]);

  useLayoutEffect(() => {
    const element = canvas.current;
    if (element === null) return undefined;
    return startFace(element, {
      look: () => look.current,
      levels: () => levels.current,
      reduced: () => reduced.current,
      lineColor,
    });
  }, [levels, lineColor]);

  return (
    <canvas
      ref={canvas}
      aria-hidden="true"
      data-look={lookOf(state)}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      className="block size-full"
    />
  );
}
