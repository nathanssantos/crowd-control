import type { LevelsFrame } from '@crowd-control/protocol';
import {
  echoToward,
  type FaceLook,
  type FaceWeights,
  fallbackHeight,
  heardSpectrum,
  levelToward,
  SPECTRUM_BANDS,
  spectrumToward,
  motionFor,
  weightsFor,
  weightsToward,
} from './faceMotion.ts';
import {
  FACE_COLUMN_FRAGMENT_SHADER,
  FACE_FRAGMENT_SHADER,
  FACE_VERTEX_SHADER,
} from './faceShader.ts';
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

export interface FaceLevels extends LevelsFrame {
  inputBands?: readonly number[];
  outputBands?: readonly number[];
}

export interface FaceInputs {
  look: () => FaceLook;
  levels: () => FaceLevels | null;
  reduced: () => boolean;
  stillAt: () => number | null;
  sign: () => FaceSign | null;
  rest: () => FaceRest;
  lineColor: string;
}

interface Painter {
  kind: FaceRenderer;
  draw: (frame: Frame) => void;
  dispose: () => void;
}

interface Frame {
  width: number;
  height: number;
  dpr: number;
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
const FACE_UNIFORMS = [
  ...SHARED_UNIFORMS,
  'u_size',
  'u_dpr',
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

function compiled(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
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
  const vertex = compiled(gl, gl.VERTEX_SHADER, FACE_VERTEX_SHADER);
  const fragment = compiled(gl, gl.FRAGMENT_SHADER, sources.fragment);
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

function webglPainter(canvas: HTMLCanvasElement): Painter | null {
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, antialias: false });
  if (gl === null) return null;
  const columns = linked(gl, { fragment: FACE_COLUMN_FRAGMENT_SHADER, uniforms: COLUMN_UNIFORMS });
  const face = linked(gl, { fragment: FACE_FRAGMENT_SHADER, uniforms: FACE_UNIFORMS });
  const target = columnTarget(gl);
  if (columns === null || face === null || target === null) return null;
  const corners = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  for (const corner of [face.corner, columns.corner]) {
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  }

  const shared = (at: Locations<typeof SHARED_UNIFORMS>, frame: Frame, columnSpan: ColumnSpan) => {
    gl.uniform1f(at.u_time, frame.time);
    const { weights } = frame;
    gl.uniform3f(at.u_lookA, weights.idle, weights.listening, weights.thinking);
    gl.uniform3f(at.u_lookB, weights.speaking, weights.waiting, weights.muted);
    gl.uniform1f(at.u_glitches, frame.glitches);
    gl.uniform1f(at.u_margin, columnSpan.margin);
    gl.uniform1f(at.u_span, columnSpan.span);
  };
  const color = (name: 'u_line' | 'u_ghost' | 'u_wait', rgb: Rgb) => {
    gl.uniform3f(face.at[name], rgb[0], rgb[1], rgb[2]);
  };

  return {
    kind: 'webgl',
    draw: (frame) => {
      const uniforms = frame.drawing === null ? null : pathUniformsOf(frame.drawing, frame);
      const { margin, span, texels } = columnLayoutOf(uniforms?.span ?? frame.width, frame.dpr);
      const columnSpan = { margin, span };

      gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
      gl.viewport(0, 0, Math.min(texels, target.width), 1);
      gl.useProgram(columns.program);
      shared(columns.at, frame, columnSpan);
      gl.uniform1f(columns.at.u_input, frame.input);
      gl.uniform1f(columns.at.u_output, frame.output);
      gl.uniform1f(columns.at.u_echo, frame.echo);
      gl.uniform1fv(columns.at.u_inputBands, frame.inputBands ?? SILENT_SPECTRUM);
      gl.uniform1fv(columns.at.u_outputBands, frame.outputBands ?? SILENT_SPECTRUM);
      gl.uniform1f(columns.at.u_inputSpectrum, frame.inputBands === null ? 0 : 1);
      gl.uniform1f(columns.at.u_outputSpectrum, frame.outputBands === null ? 0 : 1);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, frame.width, frame.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(face.program);
      shared(face.at, frame, columnSpan);
      gl.uniform2f(face.at.u_size, frame.width, frame.height);
      gl.uniform1f(face.at.u_dpr, frame.dpr);
      color('u_line', frame.colors.line);
      color('u_ghost', frame.colors.ghost);
      color('u_wait', frame.colors.wait);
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
    },
    dispose: () => {
      gl.deleteProgram(columns.program);
      gl.deleteProgram(face.program);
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

function fallbackPath(context: CanvasRenderingContext2D, frame: Frame, drawing: Drawing) {
  const middle = frame.height / 2;
  const amplitude = middle + (trembleOf(frame) * drawing.calm - middle) * drawing.fold;
  const lifted = (index: number) => {
    const before = Math.max(index - 1, 0);
    const after = Math.min(index + 1, PATH_POINTS - 1);
    const dx = (drawing.points[after * 2] ?? 0) - (drawing.points[before * 2] ?? 0);
    const dy = (drawing.points[after * 2 + 1] ?? 0) - (drawing.points[before * 2 + 1] ?? 0);
    const length = Math.hypot(dx, dy) || 1;
    const lift =
      fallbackHeight(index / (PATH_POINTS - 1), frame.time, frame.weights, frame) * amplitude;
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

function linePainter(canvas: HTMLCanvasElement): Painter | null {
  const context = canvas.getContext('2d');
  if (context === null) return null;
  return {
    kind: 'line',
    draw: (frame) => {
      context.clearRect(0, 0, frame.width, frame.height);
      const middle = frame.height / 2;
      const rgb =
        frame.weights.waiting > frame.weights.speaking ? frame.colors.wait : frame.colors.line;
      const presence = frame.drawing?.presence ?? 1;
      context.strokeStyle = cssOf(rgb, (1 - 0.7 * frame.weights.muted) * presence);
      context.lineWidth = FALLBACK_WIDTH * frame.dpr;
      if (frame.drawing !== null) {
        fallbackPath(context, frame, frame.drawing);
        return;
      }
      context.beginPath();
      for (let index = 0; index <= FALLBACK_POINTS; index += 1) {
        const x = index / FALLBACK_POINTS;
        const y = middle - fallbackHeight(x, frame.time, frame.weights, frame) * middle;
        if (index === 0) context.moveTo(0, y);
        else context.lineTo(x * frame.width, y);
      }
      context.stroke();
    },
    dispose: () => undefined,
  };
}

function restingShapes(): (rest: FaceRest) => RestingShape {
  const known = new Map<string, RestingShape>();
  return (rest) => {
    const key = restKeyOf(rest);
    const cached = known.get(key);
    if (cached !== undefined) return cached;
    const shaped: RestingShape =
      rest.kind === 'line'
        ? RESTING_LINE
        : rest.kind === 'figure'
          ? { key, shape: { kind: 'figure', figure: rest.figure } }
          : { key, shape: { kind: 'sign', path: resampled(SIGNS[rest.id]) } };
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

export function startFace(canvas: HTMLCanvasElement, inputs: FaceInputs): () => void {
  const painter = webglPainter(canvas) ?? linePainter(canvas);
  canvas.dataset.renderer = painter?.kind ?? 'none';
  if (painter === null) return () => undefined;
  const colorsNow = () => faceColorsFrom(canvas.parentElement ?? document.body, inputs.lineColor);
  let colors = colorsNow();
  const themeWatch = new MutationObserver(() => {
    colors = colorsNow();
  });
  themeWatch.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
  const pathOf = signPaths();
  const restingShapeOf = restingShapes();
  let weights = weightsFor(inputs.look());
  let input = 0;
  let output = 0;
  let echo = 0;
  let inputBands: Float32Array | null = null;
  let outputBands: Float32Array | null = null;
  let time = 0;
  let timeline = restingTimeline(restingShapeOf(inputs.rest()));
  let last = performance.now();
  let frameId = 0;

  const render = (now: number) => {
    const elapsed = Math.min((now - last) / MS_PER_SECOND, LONGEST_STEP_S);
    last = now;
    const reduced = inputs.reduced();
    const motion = motionFor(reduced);
    const levels = inputs.levels();
    const heardInput = (levels?.input ?? 0) * motion.levelShare;
    const heardOutput = (levels?.output ?? 0) * motion.levelShare;
    const heardInputBands = heardSpectrum(levels?.inputBands, motion.levelShare);
    const heardOutputBands = heardSpectrum(levels?.outputBands, motion.levelShare);
    const stillAt = inputs.stillAt();
    const sign = inputs.sign();
    const rest = restingShapeOf(inputs.rest());
    if (stillAt === null) {
      time += elapsed * motion.pace;
      weights = weightsToward(weights, weightsFor(inputs.look()), elapsed);
      input = levelToward(input, heardInput, elapsed);
      output = levelToward(output, heardOutput, elapsed);
      echo = echoToward(echo, output, elapsed);
      inputBands = spectrumToward(inputBands, heardInputBands, elapsed);
      outputBands = spectrumToward(outputBands, heardOutputBands, elapsed);
      timeline = advanceTimeline(timeline, { request: sign, rest, pathOf, nowMs: now, reduced });
    } else {
      time = stillAt;
      weights = weightsFor(inputs.look());
      input = heardInput;
      output = heardOutput;
      echo = heardOutput;
      inputBands = heardInputBands;
      outputBands = heardOutputBands;
      timeline = heldTimeline(sign, { path: sign === null ? null : pathOf(sign), rest });
    }
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const shapeNow = shapeAt(timeline, now);
    const drawing = shapeNow.resting
      ? null
      : {
          ...resolvedShape(shapeNow.shape, { canvas: { width, height }, time }),
          presence: shapeNow.presence,
          calm: 1 - WAITING_CALM * weights.waiting,
        };
    const signState = drawing === null ? 'none' : 'drawing';
    if (canvas.dataset.sign !== signState) canvas.dataset.sign = signState;
    const showing = showingOf(timeline);
    if (canvas.dataset.showing !== showing) canvas.dataset.showing = showing;
    painter.draw({
      width,
      height,
      dpr,
      time,
      weights,
      input,
      output,
      echo,
      inputBands,
      outputBands,
      glitches: motion.glitches,
      colors,
      drawing,
    });
    frameId = requestAnimationFrame(render);
  };
  frameId = requestAnimationFrame(render);

  return () => {
    cancelAnimationFrame(frameId);
    themeWatch.disconnect();
    painter.dispose();
  };
}
