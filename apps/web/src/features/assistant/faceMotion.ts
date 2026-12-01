import type { AssistantState } from '@crowd-control/protocol';

export const FACE_LOOKS = [
  'idle',
  'listening',
  'thinking',
  'speaking',
  'waiting',
  'muted',
] as const;
export type FaceLook = (typeof FACE_LOOKS)[number];
export type FaceWeights = Record<FaceLook, number>;

const STATE_SETTLES_S = 0.18;
const LEVEL_RISES_S = 0.04;
const LEVEL_FALLS_S = 0.22;
const ECHO_FOLLOWS_S = 0.35;
const REDUCED_MOTION_PACE = 0.25;
const REDUCED_LEVEL_SHARE = 0.55;

export function lookOf(state: AssistantState): FaceLook {
  return state === 'unavailable' || state === 'handed_over' ? 'muted' : state;
}

export function weightsFor(look: FaceLook): FaceWeights {
  return {
    idle: look === 'idle' ? 1 : 0,
    listening: look === 'listening' ? 1 : 0,
    thinking: look === 'thinking' ? 1 : 0,
    speaking: look === 'speaking' ? 1 : 0,
    waiting: look === 'waiting' ? 1 : 0,
    muted: look === 'muted' ? 1 : 0,
  };
}

export const NO_LOOK_WEIGHTS: FaceWeights = {
  idle: 0,
  listening: 0,
  thinking: 0,
  speaking: 0,
  waiting: 0,
  muted: 0,
};

export const HEARD_LINE_SHARE = 0.5;

export interface FaceHeard {
  look: FaceLook;
  hearingWhileThinking: boolean;
}

export function hearingTargetOf({ look, hearingWhileThinking }: FaceHeard): number {
  return look === 'thinking' && hearingWhileThinking ? 1 : 0;
}

export function heardLineWeights(hearing: number): FaceWeights {
  return {
    idle: 0,
    listening: HEARD_LINE_SHARE * hearing,
    thinking: 0,
    speaking: 0,
    waiting: 0,
    muted: 0,
  };
}

export interface Approach<Value> {
  target: Value;
  elapsedS: number;
}

interface Easing extends Approach<number> {
  settlesS: number;
}

function eased(current: number, { target, elapsedS, settlesS }: Easing): number {
  return current + (target - current) * (1 - Math.exp(-elapsedS / settlesS));
}

export function weightsToward(
  current: FaceWeights,
  { target, elapsedS }: Approach<FaceWeights>,
): FaceWeights {
  const state = (look: keyof FaceWeights) =>
    eased(current[look], { target: target[look], elapsedS, settlesS: STATE_SETTLES_S });
  return {
    idle: state('idle'),
    listening: state('listening'),
    thinking: state('thinking'),
    speaking: state('speaking'),
    waiting: state('waiting'),
    muted: state('muted'),
  };
}

export function hearingToward(current: number, { target, elapsedS }: Approach<number>): number {
  return eased(current, { target, elapsedS, settlesS: STATE_SETTLES_S });
}

export function levelToward(current: number, { target, elapsedS }: Approach<number>): number {
  return eased(current, {
    target,
    elapsedS,
    settlesS: target > current ? LEVEL_RISES_S : LEVEL_FALLS_S,
  });
}

export const SPECTRUM_BANDS = 24;

export function heardSpectrum(
  bands: readonly number[] | undefined,
  share: number,
): Float32Array | null {
  if (bands?.length !== SPECTRUM_BANDS) return null;
  return Float32Array.from(bands, (band) => Math.min(Math.max(band, 0), 1) * share);
}

const LOUD_BAND_RMS = 0.45;

export function loudnessOf(bands: readonly number[] | undefined, level: number): number {
  if (bands?.length !== SPECTRUM_BANDS) return level;
  const squares = bands.reduce((sum, band) => sum + Math.min(Math.max(band, 0), 1) ** 2, 0);
  return Math.min(Math.sqrt(squares / SPECTRUM_BANDS) / LOUD_BAND_RMS, 1);
}

export function spectrumToward(
  current: Float32Array | null,
  { target, elapsedS }: Approach<Float32Array | null>,
): Float32Array | null {
  if (target === null) return null;
  return target.map((band, index) =>
    levelToward(current?.[index] ?? 0, { target: band, elapsedS }),
  );
}

export function echoToward(current: number, { target, elapsedS }: Approach<number>): number {
  return eased(current, { target, elapsedS, settlesS: ECHO_FOLLOWS_S });
}

export interface Motion {
  pace: number;
  levelShare: number;
  glitches: number;
}

export function motionFor(reduced: boolean): Motion {
  return reduced
    ? { pace: REDUCED_MOTION_PACE, levelShare: REDUCED_LEVEL_SHARE, glitches: 0 }
    : { pace: 1, levelShare: 1, glitches: 1 };
}

const ENVELOPE_POWER = 1.5;

function envelope(x: number): number {
  return Math.sin(Math.PI * Math.min(Math.max(x, 0), 1)) ** ENVELOPE_POWER;
}

export interface FallbackMoment {
  time: number;
  weights: FaceWeights;
  input: number;
  output: number;
}

export function fallbackHeight(x: number, { time, weights, ...levels }: FallbackMoment): number {
  const idle = 0.05 * (0.55 + 0.45 * Math.sin(time * 0.8)) * Math.sin(x * 7 + time * 0.6);
  const listening = (0.05 + 0.6 * levels.input) * Math.sin(x * 11 + time * 3.2);
  const thinking = 0.12 * Math.sin(x * 34 - time * 9) * Math.sin(x * 3 - time);
  const speaking = (0.06 + 0.62 * levels.output) * Math.sin(x * 13 + time * 5.4);
  const waiting = 0.06 * (0.5 + 0.5 * Math.sin(time * 3.4)) * Math.sin(x * 8 + time * 1.4);
  return (
    envelope(x) *
    (weights.idle * idle +
      weights.listening * listening +
      weights.thinking * thinking +
      weights.speaking * speaking +
      weights.waiting * waiting)
  );
}
