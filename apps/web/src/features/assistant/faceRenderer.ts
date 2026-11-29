import type { LevelsFrame } from '@crowd-control/protocol';
import {
  echoToward,
  type FaceLook,
  type FaceWeights,
  fallbackHeight,
  levelToward,
  motionFor,
  weightsFor,
  weightsToward,
} from './faceMotion.ts';
import { FACE_FRAGMENT_SHADER, FACE_VERTEX_SHADER } from './faceShader.ts';
import { type FaceColors, faceColorsFrom, type Rgb } from './tokenColors.ts';

export type FaceRenderer = 'webgl' | 'line' | 'none';

export interface FaceInputs {
  look: () => FaceLook;
  levels: () => LevelsFrame | null;
  reduced: () => boolean;
  stillAt: () => number | null;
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
  glitches: number;
  colors: FaceColors;
}

const MS_PER_SECOND = 1000;
const LONGEST_STEP_S = 0.1;
const FALLBACK_POINTS = 160;
const FALLBACK_WIDTH = 1.5;
const CHANNEL = 255;

const UNIFORMS = [
  'u_size',
  'u_time',
  'u_dpr',
  'u_lookA',
  'u_lookB',
  'u_input',
  'u_output',
  'u_echo',
  'u_glitches',
  'u_line',
  'u_ghost',
  'u_wait',
  'u_halo',
] as const;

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

function webglPainter(canvas: HTMLCanvasElement): Painter | null {
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, antialias: false });
  if (gl === null) return null;
  const vertex = compiled(gl, gl.VERTEX_SHADER, FACE_VERTEX_SHADER);
  const fragment = compiled(gl, gl.FRAGMENT_SHADER, FACE_FRAGMENT_SHADER);
  const program = gl.createProgram();
  if (vertex === null || fragment === null) return null;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, gl.LINK_STATUS) !== true) return null;
  gl.useProgram(program);
  const corners = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, 'a_corner');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  const at = Object.fromEntries(
    UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)]),
  ) as Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
  const color = (name: 'u_line' | 'u_ghost' | 'u_wait', rgb: Rgb) => {
    gl.uniform3f(at[name], rgb[0], rgb[1], rgb[2]);
  };
  return {
    kind: 'webgl',
    draw: (frame) => {
      gl.viewport(0, 0, frame.width, frame.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(at.u_size, frame.width, frame.height);
      gl.uniform1f(at.u_time, frame.time);
      gl.uniform1f(at.u_dpr, frame.dpr);
      const { weights } = frame;
      gl.uniform3f(at.u_lookA, weights.idle, weights.listening, weights.thinking);
      gl.uniform3f(at.u_lookB, weights.speaking, weights.waiting, weights.muted);
      gl.uniform1f(at.u_input, frame.input);
      gl.uniform1f(at.u_output, frame.output);
      gl.uniform1f(at.u_echo, frame.echo);
      gl.uniform1f(at.u_glitches, frame.glitches);
      color('u_line', frame.colors.line);
      color('u_ghost', frame.colors.ghost);
      color('u_wait', frame.colors.wait);
      gl.uniform1f(at.u_halo, frame.colors.halo);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    dispose: () => {
      gl.deleteProgram(program);
      gl.deleteBuffer(corners);
    },
  };
}

function cssOf(rgb: Rgb, alpha: number): string {
  const [red, green, blue] = rgb.map((channel) => Math.round(channel * CHANNEL));
  return `rgb(${String(red)} ${String(green)} ${String(blue)} / ${String(alpha)})`;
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
      context.strokeStyle = cssOf(rgb, 1 - 0.7 * frame.weights.muted);
      context.lineWidth = FALLBACK_WIDTH * frame.dpr;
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
  let weights = weightsFor(inputs.look());
  let input = 0;
  let output = 0;
  let echo = 0;
  let time = 0;
  let last = performance.now();
  let frameId = 0;

  const render = (now: number) => {
    const elapsed = Math.min((now - last) / MS_PER_SECOND, LONGEST_STEP_S);
    last = now;
    const motion = motionFor(inputs.reduced());
    const levels = inputs.levels();
    const heardInput = (levels?.input ?? 0) * motion.levelShare;
    const heardOutput = (levels?.output ?? 0) * motion.levelShare;
    const stillAt = inputs.stillAt();
    if (stillAt === null) {
      time += elapsed * motion.pace;
      weights = weightsToward(weights, weightsFor(inputs.look()), elapsed);
      input = levelToward(input, heardInput, elapsed);
      output = levelToward(output, heardOutput, elapsed);
      echo = echoToward(echo, output, elapsed);
    } else {
      time = stillAt;
      weights = weightsFor(inputs.look());
      input = heardInput;
      output = heardOutput;
      echo = heardOutput;
    }
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    painter.draw({
      width,
      height,
      dpr,
      time,
      weights,
      input,
      output,
      echo,
      glitches: motion.glitches,
      colors,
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
