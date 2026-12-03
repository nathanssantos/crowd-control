import type { LevelsFrame } from '@crowd-control/protocol';
import {
  echoToward,
  type FaceLook,
  type FaceWeights,
  fallbackHeight,
  heardSpectrum,
  levelToward,
  loudnessOf,
  SPECTRUM_BANDS,
  spectrumToward,
  type Motion,
  motionFor,
  NO_LOOK_WEIGHTS,
  weightsFor,
  weightsToward,
} from './faceMotion.ts';
import { FACE_VERTEX_SHADER, faceColumnShaderOf, faceShaderOf } from './faceShader.ts';
import { boundedLift, neighborsAround, seamedValue, seamUniformsOf } from './signs/pathSeams.ts';
import { columnLayoutOf, type Drawing, pathUniformsOf } from './signs/pathUniforms.ts';
import { trembleOf } from './signs/signLayout.ts';
import { SIGNS } from './signs/signLibrary.ts';
import {
  advanceTimeline,
  type FaceSign,
  heldTimeline,
  RESTING_LINE,
  type RestingShape,
  resolvedShape,
  restingTimeline,
  type SignTimeline,
  shapeAt,
} from './signs/signMotion.ts';
import { type FaceRest, restKeyOf } from './signs/stateShapes.ts';
import { PATH_POINTS, type ResampledPath, resampled } from './signs/signResample.ts';
import { textPath } from './signs/strokeFont.ts';
import { type FaceColors, faceColorsFrom, type Rgb } from './tokenColors.ts';

export type FaceRenderer = 'webgl' | 'line' | 'none';

export type FaceLevels = LevelsFrame;

export interface FaceInputs {
  look: () => FaceLook;
  levels: () => FaceLevels | null;
  reduced: () => boolean;
  stillAt: () => number | null;
  sign: () => FaceSign | null;
  rest: () => FaceRest;
  lineColor: string;
  weightReferenceSide?: number | null;
}

interface Painter {
  kind: FaceRenderer;
  draw: (frame: Frame) => void;
  dispose: () => void;
}

interface Frame {
  width: number;
  height: number;
  lineUnit: number;
  time: number;
  weights: FaceWeights;
  input: number;
  output: number;
  echo: number;
  inputBands: Float32Array | null;
  outputBands: Float32Array | null;
  glitches: number;
  colors: FaceColors;
  drawing: Drawing | null;
}

interface ColumnSpan {
  margin: number;
  span: number;
}

const MS_PER_SECOND = 1000;
const LONGEST_STEP_S = 0.1;
const FALLBACK_POINTS = 160;
const FALLBACK_WIDTH = 1.5;
const FALLBACK_INK = 0.5;
const CHANNEL = 255;
const LARGEST_COLUMNS = 16384;
const WAITING_CALM = 0.8;

const SHARED_UNIFORMS = [
  'u_time',
  'u_lookA',
  'u_lookB',
  'u_glitches',
  'u_margin',
  'u_span',
  'u_seams',
] as const;
const COLUMN_UNIFORMS = [
  ...SHARED_UNIFORMS,
  'u_input',
  'u_output',
  'u_echo',
  'u_inputBands',
  'u_outputBands',
  'u_inputSpectrum',
  'u_outputSpectrum',
] as const;
const SILENT_SPECTRUM = new Float32Array(SPECTRUM_BANDS);
const NO_SEAMS = seamUniformsOf([]);
const FACE_UNIFORMS = [
  ...SHARED_UNIFORMS,
  'u_size',
  'u_lineUnit',
  'u_line',
  'u_ghost',
  'u_wait',
  'u_halo',
  'u_columns',
  'u_columnsWidth',
  'u_drawing',
  'u_amplitude',
  'u_cutoff',
  'u_fold',
  'u_presence',
  'u_path',
  'u_chunks',
] as const;

type Locations<Names extends readonly string[]> = Record<
  Names[number],
  WebGLUniformLocation | null
>;

interface ShaderSource {
  type: number;
  source: string;
}

function compiled(gl: WebGLRenderingContext, { type, source }: ShaderSource): WebGLShader | null {
  const shader = gl.createShader(type);
  if (shader === null) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS) === true) return shader;
  console.warn('the face shader did not compile', gl.getShaderInfoLog(shader));
  gl.deleteShader(shader);
  return null;
}

function linked<Names extends readonly string[]>(
  gl: WebGLRenderingContext,
  sources: { fragment: string; uniforms: Names },
): { program: WebGLProgram; at: Locations<Names>; corner: number } | null {
  const vertex = compiled(gl, { type: gl.VERTEX_SHADER, source: FACE_VERTEX_SHADER });
  const fragment = compiled(gl, { type: gl.FRAGMENT_SHADER, source: sources.fragment });
  if (vertex === null || fragment === null) return null;
  const program = gl.createProgram();
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, gl.LINK_STATUS) !== true) return null;
  const at = Object.fromEntries(
    sources.uniforms.map((name) => [name, gl.getUniformLocation(program, name)]),
  ) as Locations<Names>;
  return { program, at, corner: gl.getAttribLocation(program, 'a_corner') };
}

function columnTarget(gl: WebGLRenderingContext) {
  if (gl.getExtension('OES_texture_float') === null) return null;
  const width = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number, LARGEST_COLUMNS);
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, 1, 0, gl.RGBA, gl.FLOAT, null);
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (!complete) return null;
  return { texture, framebuffer, width };
}

type Program<Names extends readonly string[]> = NonNullable<ReturnType<typeof linked<Names>>>;

interface Programs {
  columns: Program<typeof COLUMN_UNIFORMS>;
  face: Program<typeof FACE_UNIFORMS>;
}

interface Scene extends Programs {
  gl: WebGLRenderingContext;
  target: NonNullable<ReturnType<typeof columnTarget>>;
}

interface Scenes {
  plain: Scene;
  drawing: Scene;
}

interface Pass {
  texels: number;
  frame: Frame;
  columnSpan: ColumnSpan;
  uniforms: ReturnType<typeof pathUniformsOf> | null;
}

interface SharedUniforms {
  at: Locations<typeof SHARED_UNIFORMS>;
  frame: Frame;
  columnSpan: ColumnSpan;
  seams: Float32Array;
}

function setShared(gl: WebGLRenderingContext, { at, frame, columnSpan, seams }: SharedUniforms) {
  gl.uniform1f(at.u_time, frame.time);
  const { weights } = frame;
  gl.uniform3f(at.u_lookA, weights.idle, weights.listening, weights.thinking);
  gl.uniform3f(at.u_lookB, weights.speaking, weights.waiting, weights.muted);
  gl.uniform1f(at.u_glitches, frame.glitches);
  gl.uniform1f(at.u_margin, columnSpan.margin);
  gl.uniform1f(at.u_span, columnSpan.span);
  gl.uniform4fv(at.u_seams, seams);
}

function drawColumns(
  { gl, columns, target }: Scene,
  { frame, columnSpan, texels, uniforms }: Pass,
) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
  gl.viewport(0, 0, Math.min(texels, target.width), 1);
  gl.useProgram(columns.program);
  setShared(gl, { at: columns.at, frame, columnSpan, seams: uniforms?.seams ?? NO_SEAMS });
  gl.uniform1f(columns.at.u_input, frame.input);
  gl.uniform1f(columns.at.u_output, frame.output);
  gl.uniform1f(columns.at.u_echo, frame.echo);
  gl.uniform1fv(columns.at.u_inputBands, frame.inputBands ?? SILENT_SPECTRUM);
  gl.uniform1fv(columns.at.u_outputBands, frame.outputBands ?? SILENT_SPECTRUM);
  gl.uniform1f(columns.at.u_inputSpectrum, frame.inputBands === null ? 0 : 1);
  gl.uniform1f(columns.at.u_outputSpectrum, frame.outputBands === null ? 0 : 1);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

const FACE_COLORS = [
  ['u_line', 'line'],
  ['u_ghost', 'ghost'],
  ['u_wait', 'wait'],
] as const;

function startFacePass(gl: WebGLRenderingContext, { frame }: Pass) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, frame.width, frame.height);
  gl.disable(gl.BLEND);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
}

function drawFace({ gl, face, target }: Scene, pass: Pass) {
  const { frame, columnSpan, uniforms } = pass;
  startFacePass(gl, pass);
  gl.useProgram(face.program);
  setShared(gl, { at: face.at, frame, columnSpan, seams: uniforms?.seams ?? NO_SEAMS });
  gl.uniform2f(face.at.u_size, frame.width, frame.height);
  gl.uniform1f(face.at.u_lineUnit, frame.lineUnit);
  for (const [name, color] of FACE_COLORS) {
    const rgb: Rgb = frame.colors[color];
    gl.uniform3f(face.at[name], rgb[0], rgb[1], rgb[2]);
  }
  gl.uniform1f(face.at.u_halo, frame.colors.halo);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, target.texture);
  gl.uniform1i(face.at.u_columns, 0);
  gl.uniform1f(face.at.u_columnsWidth, target.width);
  gl.uniform1f(face.at.u_drawing, uniforms === null ? 0 : 1);
  gl.uniform1f(face.at.u_fold, frame.drawing?.fold ?? 0);
  gl.uniform1f(face.at.u_presence, frame.drawing?.presence ?? 1);
  if (uniforms !== null) {
    gl.uniform1f(face.at.u_amplitude, uniforms.amplitude);
    gl.uniform1f(face.at.u_cutoff, uniforms.cutoff);
    gl.uniform4fv(face.at.u_path, uniforms.path);
    gl.uniform4fv(face.at.u_chunks, uniforms.chunks);
  }
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

function programsOf(gl: WebGLRenderingContext, drawing: boolean): Programs | null {
  const columns = linked(gl, {
    fragment: faceColumnShaderOf({ drawing }),
    uniforms: COLUMN_UNIFORMS,
  });
  const face = linked(gl, { fragment: faceShaderOf({ drawing }), uniforms: FACE_UNIFORMS });
  return columns === null || face === null ? null : { columns, face };
}

function warmUp(gl: WebGLRenderingContext, scenes: Scenes) {
  gl.viewport(0, 0, 1, 1);
  for (const { columns, face, target } of [scenes.plain, scenes.drawing]) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.useProgram(columns.program);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, target.texture);
    gl.useProgram(face.program);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
}

function scenesOf(canvas: HTMLCanvasElement): Scenes | null {
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, antialias: false });
  if (gl === null) return null;
  const plain = programsOf(gl, false);
  const drawing = programsOf(gl, true);
  const target = columnTarget(gl);
  if (plain === null || drawing === null || target === null) return null;
  return { plain: { gl, target, ...plain }, drawing: { gl, target, ...drawing } };
}

function webglPainter(canvas: HTMLCanvasElement): Painter | null {
  const scenes = scenesOf(canvas);
  if (scenes === null) return null;
  const { gl, target } = scenes.plain;
  const programs = [scenes.plain, scenes.drawing].flatMap(({ columns, face }) => [columns, face]);
  const corners = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  for (const { corner } of programs) {
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  }
  warmUp(gl, scenes);

  return {
    kind: 'webgl',
    draw: (frame) => {
      const uniforms = frame.drawing === null ? null : pathUniformsOf(frame.drawing, frame);
      const { margin, span, texels } = columnLayoutOf(
        uniforms?.span ?? frame.width,
        frame.lineUnit,
      );
      const pass = {
        texels,
        frame,
        columnSpan: { margin, span },
        uniforms,
      };
      const scene = frame.drawing === null ? scenes.plain : scenes.drawing;
      drawColumns(scene, pass);
      drawFace(scene, pass);
    },
    dispose: () => {
      for (const { program } of programs) gl.deleteProgram(program);
      gl.deleteBuffer(corners);
      gl.deleteTexture(target.texture);
      gl.deleteFramebuffer(target.framebuffer);
    },
  };
}

function cssOf(rgb: Rgb, alpha: number): string {
  const [red, green, blue] = rgb.map((channel) => Math.round(channel * CHANNEL));
  return `rgb(${String(red)} ${String(green)} ${String(blue)} / ${String(alpha)})`;
}

interface FallbackDrawing {
  frame: Frame;
  drawing: Drawing;
}

function fallbackPath(context: CanvasRenderingContext2D, { frame, drawing }: FallbackDrawing) {
  const middle = frame.height / 2;
  const amplitude = middle + (trembleOf(frame) * drawing.calm - middle) * drawing.fold;
  const lifted = (index: number) => {
    const { before, after } = neighborsAround(drawing.seams, {
      index,
      lastPoint: PATH_POINTS - 1,
    });
    const dx = (drawing.points[after * 2] ?? 0) - (drawing.points[before * 2] ?? 0);
    const dy = (drawing.points[after * 2 + 1] ?? 0) - (drawing.points[before * 2 + 1] ?? 0);
    const length = Math.hypot(dx, dy) || 1;
    const height = seamedValue((x) => fallbackHeight(x, frame), {
      seams: drawing.seams,
      x: index / (PATH_POINTS - 1),
    });
    const lift = boundedLift(height * amplitude, drawing.inwardBound[index] ?? 0);
    return {
      x: (drawing.points[index * 2] ?? 0) - (dy / length) * lift,
      y: frame.height - ((drawing.points[index * 2 + 1] ?? 0) + (dx / length) * lift),
    };
  };
  context.beginPath();
  let penDown = false;
  for (let index = 0; index < PATH_POINTS - 1; index += 1) {
    if ((drawing.ink[index] ?? 0) < FALLBACK_INK) {
      penDown = false;
      continue;
    }
    const from = lifted(index);
    const to = lifted(index + 1);
    if (!penDown) context.moveTo(from.x, from.y);
    context.lineTo(to.x, to.y);
    penDown = true;
  }
  context.stroke();
}

function fallbackLine(context: CanvasRenderingContext2D, frame: Frame) {
  const middle = frame.height / 2;
  context.beginPath();
  for (let index = 0; index <= FALLBACK_POINTS; index += 1) {
    const x = index / FALLBACK_POINTS;
    const y = middle - fallbackHeight(x, frame) * middle;
    if (index === 0) context.moveTo(0, y);
    else context.lineTo(x * frame.width, y);
  }
  context.stroke();
}

function linePainter(canvas: HTMLCanvasElement): Painter | null {
  const context = canvas.getContext('2d');
  if (context === null) return null;
  return {
    kind: 'line',
    draw: (frame) => {
      context.clearRect(0, 0, frame.width, frame.height);
      const rgb =
        frame.weights.waiting > frame.weights.speaking ? frame.colors.wait : frame.colors.line;
      const presence = frame.drawing?.presence ?? 1;
      context.strokeStyle = cssOf(rgb, (1 - 0.7 * frame.weights.muted) * presence);
      context.lineWidth = FALLBACK_WIDTH * frame.lineUnit;
      if (frame.drawing === null) {
        fallbackLine(context, frame);
        return;
      }
      fallbackPath(context, { frame, drawing: frame.drawing });
    },
    dispose: () => undefined,
  };
}

function restingShapeOf(rest: FaceRest, key: string): RestingShape {
  if (rest.kind === 'line' || rest.kind === 'stillLine') return RESTING_LINE;
  if (rest.kind === 'figure') return { key, shape: { kind: 'figure', figure: rest.figure } };
  return { key, shape: { kind: 'sign', path: resampled(SIGNS[rest.id]) } };
}

function restingShapes(): (rest: FaceRest) => RestingShape {
  const known = new Map<string, RestingShape>();
  return (rest) => {
    const key = restKeyOf(rest);
    const cached = known.get(key);
    if (cached !== undefined) return cached;
    const shaped = restingShapeOf(rest, key);
    known.set(key, shaped);
    return shaped;
  };
}

function signPaths(): (sign: FaceSign) => ResampledPath | null {
  const known = new WeakMap<FaceSign, ResampledPath | null>();
  return (sign) => {
    const cached = known.get(sign);
    if (cached !== undefined) return cached;
    const path = sign.kind === 'symbol' ? SIGNS[sign.id] : textPath(sign.text);
    const result = path === null ? null : resampled(path);
    known.set(sign, result);
    return result;
  };
}

function showingOf(timeline: SignTimeline): string {
  const { request } = timeline;
  if (request === null || timeline.returnsAtMs === null) return '';
  return request.kind === 'symbol' ? request.id : 'text';
}

interface Heard {
  input: number;
  output: number;
  inputBands: Float32Array | null;
  outputBands: Float32Array | null;
}

interface Motionless {
  time: number;
  weights: FaceWeights;
  echo: number;
}

type FaceState = Heard & Motionless;

function heardNow(inputs: FaceInputs, levelShare: number): Heard {
  const levels = inputs.levels();
  return {
    input: loudnessOf(levels?.inputBands, levels?.input ?? 0) * levelShare,
    output: loudnessOf(levels?.outputBands, levels?.output ?? 0) * levelShare,
    inputBands: heardSpectrum(levels?.inputBands, levelShare),
    outputBands: heardSpectrum(levels?.outputBands, levelShare),
  };
}

interface FaceStep {
  heard: Heard;
  weights: FaceWeights;
  elapsedS: number;
  pace: number;
}

function followed(state: FaceState, { heard, weights, elapsedS, pace }: FaceStep): FaceState {
  const output = levelToward(state.output, { target: heard.output, elapsedS });
  return {
    time: state.time + elapsedS * pace,
    weights: weightsToward(state.weights, { target: weights, elapsedS }),
    input: levelToward(state.input, { target: heard.input, elapsedS }),
    output,
    echo: echoToward(state.echo, { target: output, elapsedS }),
    inputBands: spectrumToward(state.inputBands, { target: heard.inputBands, elapsedS }),
    outputBands: spectrumToward(state.outputBands, { target: heard.outputBands, elapsedS }),
  };
}

interface StillMoment {
  time: number;
  weights: FaceWeights;
}

function heldStill(heard: Heard, { time, weights }: StillMoment): FaceState {
  return { ...heard, time, weights, echo: heard.output };
}

interface LookWeighing {
  look: FaceLook;
  rest: FaceRest;
  timeline: SignTimeline;
  nowMs: number;
}

function lookWeightsOf({ look, rest, timeline, nowMs }: LookWeighing): FaceWeights {
  const restsStill =
    rest.kind === 'stillLine' && timeline.returnsAtMs === null && shapeAt(timeline, nowMs).resting;
  return restsStill ? NO_LOOK_WEIGHTS : weightsFor(look);
}

export function lineScaleOf({
  width,
  height,
  weightReferenceSide,
}: {
  width: number;
  height: number;
  weightReferenceSide: number | null;
}): number {
  if (weightReferenceSide === null || weightReferenceSide <= 0) return 1;
  return Math.max(1, Math.min(width, height) / weightReferenceSide);
}

function fittedCanvas(canvas: HTMLCanvasElement, weightReferenceSide: number | null) {
  const dpr = window.devicePixelRatio || 1;
  const width = Math.max(1, Math.round(canvas.clientWidth * dpr));
  const height = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const lineScale = lineScaleOf({
    width: canvas.clientWidth,
    height: canvas.clientHeight,
    weightReferenceSide,
  });
  return { lineUnit: dpr * lineScale, width, height };
}

interface DrawingMoment {
  nowMs: number;
  size: { width: number; height: number };
  state: FaceState;
}

function drawingAt(timeline: SignTimeline, { nowMs, size, state }: DrawingMoment) {
  const shapeNow = shapeAt(timeline, nowMs);
  if (shapeNow.resting) return null;
  return {
    ...resolvedShape(shapeNow.shape, {
      canvas: { width: size.width, height: size.height },
      time: state.time,
    }),
    presence: shapeNow.presence,
    calm: 1 - WAITING_CALM * state.weights.waiting,
  };
}

interface CanvasMarks {
  sign: string;
  showing: string;
}

function markCanvas(canvas: HTMLCanvasElement, { sign, showing }: CanvasMarks) {
  if (canvas.dataset.sign !== sign) canvas.dataset.sign = sign;
  if (canvas.dataset.showing !== showing) canvas.dataset.showing = showing;
}

function watchedColors(canvas: HTMLCanvasElement, lineColor: string) {
  const colorsNow = () => faceColorsFrom(canvas.parentElement ?? document.body, lineColor);
  let colors = colorsNow();
  const themeWatch = new MutationObserver(() => {
    colors = colorsNow();
  });
  themeWatch.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
  return {
    current: () => colors,
    stop: () => {
      themeWatch.disconnect();
    },
  };
}

function stateAtStart(weights: FaceWeights): FaceState {
  return {
    time: 0,
    weights,
    input: 0,
    output: 0,
    echo: 0,
    inputBands: null,
    outputBands: null,
  };
}

interface FaceStepInputs {
  inputs: FaceInputs;
  pathOf: (sign: FaceSign) => ResampledPath | null;
  restingShapeOf: (rest: FaceRest) => RestingShape;
  nowMs: number;
  elapsedS: number;
}

interface FaceNow {
  state: FaceState;
  timeline: SignTimeline;
}

function steppedFace(current: FaceNow, step: FaceStepInputs): FaceNow & { motion: Motion } {
  const { inputs, pathOf, nowMs, elapsedS } = step;
  const reduced = inputs.reduced();
  const motion = motionFor(reduced);
  const heard = heardNow(inputs, motion.levelShare);
  const stillAt = inputs.stillAt();
  const sign = inputs.sign();
  const faceRest = inputs.rest();
  const rest = step.restingShapeOf(faceRest);
  const look = inputs.look();
  const timeline =
    stillAt === null
      ? advanceTimeline(current.timeline, { request: sign, rest, pathOf, nowMs, reduced })
      : heldTimeline(sign, { path: sign === null ? null : pathOf(sign), rest });
  const weights = lookWeightsOf({ look, rest: faceRest, timeline, nowMs });
  const state =
    stillAt === null
      ? followed(current.state, { heard, weights, elapsedS, pace: motion.pace })
      : heldStill(heard, { time: stillAt, weights });
  return { state, timeline, motion };
}

export function startFace(canvas: HTMLCanvasElement, inputs: FaceInputs): () => void {
  const painter = webglPainter(canvas) ?? linePainter(canvas);
  canvas.dataset.renderer = painter?.kind ?? 'none';
  if (painter === null) return () => undefined;
  const colors = watchedColors(canvas, inputs.lineColor);
  const pathOf = signPaths();
  const restingShapeOf = restingShapes();
  let timeline = restingTimeline(restingShapeOf(inputs.rest()));
  let last = performance.now();
  let state = stateAtStart(
    lookWeightsOf({ look: inputs.look(), rest: inputs.rest(), timeline, nowMs: last }),
  );
  let frameId = 0;
  let lastStillFrame: string | null = null;

  const render = (now: number) => {
    const elapsedS = Math.min((now - last) / MS_PER_SECOND, LONGEST_STEP_S);
    last = now;
    const stepped = steppedFace(
      { state, timeline },
      { inputs, pathOf, restingShapeOf, nowMs: now, elapsedS },
    );
    state = stepped.state;
    timeline = stepped.timeline;
    const size = fittedCanvas(canvas, inputs.weightReferenceSide ?? null);
    const drawing = drawingAt(timeline, { nowMs: now, size, state });
    markCanvas(canvas, {
      sign: drawing === null ? 'none' : 'drawing',
      showing: showingOf(timeline),
    });
    const frame = {
      ...size,
      ...state,
      glitches: stepped.motion.glitches,
      colors: colors.current(),
      drawing,
    };
    const stillFrame = inputs.stillAt() === null ? null : JSON.stringify(frame);
    if (stillFrame === null || stillFrame !== lastStillFrame) painter.draw(frame);
    lastStillFrame = stillFrame;
    frameId = requestAnimationFrame(render);
  };
  frameId = requestAnimationFrame(render);

  return () => {
    cancelAnimationFrame(frameId);
    colors.stop();
    painter.dispose();
  };
}
