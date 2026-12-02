import type { AssistantState, WaitEnd, WaitKind } from '@crowd-control/protocol';
import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { lookOf } from './faceMotion.ts';
import { type FaceLevels, startFace } from './faceRenderer.ts';
import type { FaceSign } from './signs/signMotion.ts';
import {
  type Conversation,
  entrySignOf,
  type FaceRest,
  type FaceState,
  restKeyOf,
  restOf,
  shownStateOf,
} from './signs/stateShapes.ts';

export interface OscilloscopeLineProps {
  state: AssistantState;
  levels: RefObject<FaceLevels | null>;
  reducedMotion: boolean;
  lineColor: string;
  hearingWhileThinking?: boolean;
  conversation?: Conversation;
  stateShapes?: boolean;
  stillAt?: number;
  sign?: FaceSign | null;
  weightReferenceSide?: number | null;
  waitingFor?: WaitKind | null;
  waitEnded?: WaitEnd | null;
}

const PLAIN_LINE: FaceRest = { kind: 'line' };

interface FaceInputsOptions {
  face: FaceState;
  shownState: AssistantState;
  reducedMotion: boolean;
  stateShapes: boolean;
  stillAt: number | undefined;
  sign: FaceSign | null;
  rest: FaceRest;
}

function useFaceInputs({
  face,
  shownState,
  reducedMotion,
  stateShapes,
  stillAt,
  sign,
  rest,
}: FaceInputsOptions) {
  const look = useRef(lookOf(shownState));
  const reduced = useRef(reducedMotion);
  const still = useRef(stillAt ?? null);
  const drawn = useRef(sign);
  const before = useRef<FaceState | null>(null);
  const resting = useRef(rest);

  useEffect(() => {
    look.current = lookOf(shownState);
    reduced.current = reducedMotion;
    still.current = stillAt ?? null;
    resting.current = rest;
  }, [shownState, reducedMotion, stillAt, rest]);

  useEffect(() => {
    drawn.current = sign;
  }, [sign]);

  useEffect(() => {
    const entry = stateShapes ? entrySignOf(before.current, face) : null;
    before.current = face;
    if (entry !== null) drawn.current = { kind: 'symbol', ...entry };
  }, [face, stateShapes]);

  return { look, reduced, still, drawn, resting };
}

interface StartedFace {
  inputs: ReturnType<typeof useFaceInputs>;
  levels: RefObject<FaceLevels | null>;
  lineColor: string;
  weightReferenceSide: number | null;
}

function useStartedFace(
  canvas: RefObject<HTMLCanvasElement | null>,
  { inputs, levels, lineColor, weightReferenceSide }: StartedFace,
) {
  const { look, reduced, still, drawn, resting } = inputs;
  useLayoutEffect(() => {
    const element = canvas.current;
    if (element === null) return undefined;
    return startFace(element, {
      look: () => look.current,
      levels: () => levels.current,
      reduced: () => reduced.current,
      stillAt: () => still.current,
      sign: () => drawn.current,
      rest: () => resting.current,
      lineColor,
      weightReferenceSide,
    });
  }, [canvas, levels, lineColor, weightReferenceSide, look, reduced, still, drawn, resting]);
}

export function OscilloscopeLine({
  state,
  levels,
  reducedMotion,
  lineColor,
  hearingWhileThinking = false,
  conversation = 'open',
  stateShapes = true,
  stillAt,
  sign = null,
  weightReferenceSide = null,
  waitingFor = null,
  waitEnded = null,
}: OscilloscopeLineProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const shownState = shownStateOf(state, hearingWhileThinking);
  const face = useMemo(
    () => ({ state, conversation, waitingFor, waitEnded }),
    [state, conversation, waitingFor, waitEnded],
  );
  const rest = stateShapes ? restOf({ ...face, state: shownState }) : PLAIN_LINE;
  const inputs = useFaceInputs({
    face,
    shownState,
    reducedMotion,
    stateShapes,
    stillAt,
    sign,
    rest,
  });
  useStartedFace(canvas, { inputs, levels, lineColor, weightReferenceSide });

  return (
    <canvas
      ref={canvas}
      aria-hidden="true"
      data-look={lookOf(shownState)}
      data-hearing={hearingWhileThinking && state === 'thinking' ? 'true' : 'false'}
      data-rest={restKeyOf(rest)}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      className="block size-full"
    />
  );
}
