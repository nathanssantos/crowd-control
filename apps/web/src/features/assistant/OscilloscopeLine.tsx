import type { AssistantState } from '@crowd-control/protocol';
import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import { lookOf } from './faceMotion.ts';
import { type FaceLevels, startFace } from './faceRenderer.ts';
import { DEFAULT_HOLD_MS, type FaceSign } from './signs/signMotion.ts';
import {
  type Conversation,
  entrySignOf,
  type FaceRest,
  type FaceState,
  restKeyOf,
  restOf,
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
  weightReferenceHeight?: number | null;
}

const PLAIN_LINE: FaceRest = { kind: 'line' };

interface FaceInputsOptions {
  state: AssistantState;
  hearingWhileThinking: boolean;
  reducedMotion: boolean;
  conversation: Conversation;
  stateShapes: boolean;
  stillAt: number | undefined;
  sign: FaceSign | null;
  rest: FaceRest;
}

function useFaceInputs({
  state,
  hearingWhileThinking,
  reducedMotion,
  conversation,
  stateShapes,
  stillAt,
  sign,
  rest,
}: FaceInputsOptions) {
  const look = useRef(lookOf(state));
  const hearing = useRef(hearingWhileThinking);
  const reduced = useRef(reducedMotion);
  const still = useRef(stillAt ?? null);
  const drawn = useRef(sign);
  const before = useRef<FaceState | null>(null);
  const resting = useRef(rest);

  useEffect(() => {
    look.current = lookOf(state);
    hearing.current = hearingWhileThinking;
    reduced.current = reducedMotion;
    still.current = stillAt ?? null;
    resting.current = rest;
  }, [state, hearingWhileThinking, reducedMotion, stillAt, rest]);

  useEffect(() => {
    drawn.current = sign;
  }, [sign]);

  useEffect(() => {
    const now = { state, conversation };
    const entry = stateShapes ? entrySignOf(before.current, now) : null;
    before.current = now;
    if (entry !== null) drawn.current = { kind: 'symbol', id: entry, holdMs: DEFAULT_HOLD_MS };
  }, [state, conversation, stateShapes]);

  return { look, hearing, reduced, still, drawn, resting };
}

interface StartedFace {
  inputs: ReturnType<typeof useFaceInputs>;
  levels: RefObject<FaceLevels | null>;
  lineColor: string;
  weightReferenceHeight: number | null;
}

function useStartedFace(
  canvas: RefObject<HTMLCanvasElement | null>,
  { inputs, levels, lineColor, weightReferenceHeight }: StartedFace,
) {
  const { look, hearing, reduced, still, drawn, resting } = inputs;
  useLayoutEffect(() => {
    const element = canvas.current;
    if (element === null) return undefined;
    return startFace(element, {
      look: () => look.current,
      hearingWhileThinking: () => hearing.current,
      levels: () => levels.current,
      reduced: () => reduced.current,
      stillAt: () => still.current,
      sign: () => drawn.current,
      rest: () => resting.current,
      lineColor,
      weightReferenceHeight,
    });
  }, [
    canvas,
    levels,
    lineColor,
    weightReferenceHeight,
    look,
    hearing,
    reduced,
    still,
    drawn,
    resting,
  ]);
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
  weightReferenceHeight = null,
}: OscilloscopeLineProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const rest = stateShapes ? restOf({ state, conversation }) : PLAIN_LINE;
  const inputs = useFaceInputs({
    state,
    hearingWhileThinking,
    reducedMotion,
    conversation,
    stateShapes,
    stillAt,
    sign,
    rest,
  });
  useStartedFace(canvas, { inputs, levels, lineColor, weightReferenceHeight });

  return (
    <canvas
      ref={canvas}
      aria-hidden="true"
      data-look={lookOf(state)}
      data-hearing={hearingWhileThinking && state === 'thinking' ? 'true' : 'false'}
      data-rest={restKeyOf(rest)}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      className="block size-full"
    />
  );
}
