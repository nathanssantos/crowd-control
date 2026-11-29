import { afterEach, describe, expect, it, vi } from 'vitest';
import { startFace } from './faceRenderer.ts';
import { SIGNS } from './signs/signLibrary.ts';
import { DEFAULT_HOLD_MS, type FaceSign } from './signs/signMotion.ts';
import { faceColorsFrom, THEME_LINE_COLOR } from './tokenColors.ts';

const TEAL = 'rgb(0, 128, 128)';
const REFUSED: FaceSign = { kind: 'symbol', id: 'refused', holdMs: DEFAULT_HOLD_MS };

function pixelPainted(fillStyle: string): number[] {
  if (fillStyle.includes('attention')) return [255, 153, 0, 255];
  if (fillStyle === TEAL) return [0, 128, 128, 255];
  return [51, 102, 255, 255];
}

function flatContext() {
  const context = {
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    getImageData: () => ({
      data: new Uint8ClampedArray(pixelPainted(context.fillStyle)),
    }),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0,
  };
  return context;
}

function canvasWith(contexts: { webgl: unknown; flat: unknown }) {
  vi.spyOn(window, 'getComputedStyle').mockImplementation(
    (element) => ({ color: (element as HTMLElement).style.color }) as CSSStyleDeclaration,
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
    kind === 'webgl' ? contexts.webgl : contexts.flat) as HTMLCanvasElement['getContext']);
  const canvas = document.createElement('canvas');
  document.body.append(canvas);
  return canvas;
}

interface FakeGl {
  context: WebGLRenderingContext;
  calls: Map<string, unknown[][]>;
}

function fakeWebgl(answers: Partial<Record<string, (...args: unknown[]) => unknown>> = {}): FakeGl {
  const calls = new Map<string, unknown[][]>();
  const defaults: Record<string, (...args: unknown[]) => unknown> = {
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    getExtension: () => ({}),
    getParameter: () => 4096,
    getUniformLocation: (_program, name) => ({ name }),
    getAttribLocation: () => 0,
    checkFramebufferStatus: () => 'FRAMEBUFFER_COMPLETE',
    getShaderInfoLog: () => 'syntax error',
  };
  const context = new Proxy(
    {},
    {
      get: (_target, property) => {
        if (typeof property !== 'string') return undefined;
        if (/^[A-Z0-9_]+$/u.test(property)) return property;
        return (...args: unknown[]) => {
          calls.set(property, [...(calls.get(property) ?? []), args]);
          const answer = answers[property] ?? defaults[property];
          return answer === undefined ? {} : answer(...args);
        };
      },
    },
  ) as WebGLRenderingContext;
  return { context, calls };
}

function uniformSet(gl: FakeGl, name: string): unknown[] {
  return (gl.calls.get('uniform1f') ?? [])
    .filter(([location]) => (location as { name: string } | null)?.name === name)
    .map(([, value]) => value);
}

const STILL_FACE = {
  look: () => 'idle' as const,
  levels: () => null,
  reduced: () => true,
  stillAt: () => 1,
  rest: () => ({ kind: 'line' as const }),
  lineColor: THEME_LINE_COLOR,
};

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('the face renderer', () => {
  it('without WebGL it draws the fallback line', async () => {
    const flat = flatContext();
    const canvas = canvasWith({ webgl: null, flat });
    const stop = startFace(canvas, {
      look: () => 'speaking',
      levels: () => ({ input: 0, output: 0.8, at: 0 }),
      reduced: () => false,
      stillAt: () => null,
      sign: () => null,
      rest: () => ({ kind: 'line' }),
      lineColor: THEME_LINE_COLOR,
    });
    expect(canvas.dataset.renderer).toBe('line');
    await vi.waitFor(() => {
      expect(flat.stroke).toHaveBeenCalled();
    });
    expect(flat.strokeStyle).toBe('rgb(51 102 255 / 1)');
    stop();
  });

  it('with no drawing context at all it says so and draws nothing', () => {
    const canvas = canvasWith({ webgl: null, flat: null });
    const stop = startFace(canvas, {
      look: () => 'idle',
      levels: () => null,
      reduced: () => true,
      stillAt: () => null,
      sign: () => null,
      rest: () => ({ kind: 'line' }),
      lineColor: THEME_LINE_COLOR,
    });
    expect(canvas.dataset.renderer).toBe('none');
    stop();
  });

  it('the colors come from the tokens of the theme', () => {
    canvasWith({ webgl: null, flat: flatContext() });
    expect(faceColorsFrom(document.body, THEME_LINE_COLOR)).toEqual({
      line: [0.2, 0.4, 1],
      ghost: [0.2, 0.4, 1],
      wait: [1, 0.6, 0],
      halo: 1,
    });
    document.documentElement.dataset.theme = 'light';
    expect(faceColorsFrom(document.body, THEME_LINE_COLOR).halo).toBeCloseTo(0.4);
    delete document.documentElement.dataset.theme;
  });

  it('the line takes the color it is given, and the ghost and the wait keep the theme', () => {
    canvasWith({ webgl: null, flat: flatContext() });
    expect(faceColorsFrom(document.body, TEAL)).toMatchObject({
      line: [0, 128 / 255, 128 / 255],
      ghost: [0.2, 0.4, 1],
      wait: [1, 0.6, 0],
    });
  });

  it('a line color given to the face reaches the drawing', async () => {
    const flat = flatContext();
    const canvas = canvasWith({ webgl: null, flat });
    const stop = startFace(canvas, {
      look: () => 'idle',
      levels: () => null,
      reduced: () => true,
      stillAt: () => null,
      sign: () => null,
      rest: () => ({ kind: 'line' }),
      lineColor: TEAL,
    });
    await vi.waitFor(() => {
      expect(flat.strokeStyle).toBe('rgb(0 128 128 / 1)');
    });
    stop();
  });

  it('without a way to read colors, the line is drawn in white', () => {
    canvasWith({ webgl: null, flat: null });
    expect(faceColorsFrom(document.body, THEME_LINE_COLOR).line).toEqual([1, 1, 1]);
  });

  it('the waiting look draws in amber, the attention color', async () => {
    const flat = flatContext();
    const canvas = canvasWith({ webgl: null, flat });
    const stop = startFace(canvas, {
      look: () => 'waiting',
      levels: () => null,
      reduced: () => false,
      stillAt: () => null,
      sign: () => null,
      rest: () => ({ kind: 'line' }),
      lineColor: THEME_LINE_COLOR,
    });
    await vi.waitFor(() => {
      expect(flat.stroke).toHaveBeenCalled();
    });
    expect(flat.strokeStyle).toBe('rgb(255 153 0 / 1)');
    stop();
  });

  it('without WebGL a sign is still drawn, lifting the pen between its strokes', async () => {
    const flat = flatContext();
    let pensDown = 0;
    let lastFrame = 0;
    flat.beginPath.mockImplementation(() => {
      pensDown = 0;
    });
    flat.moveTo.mockImplementation(() => {
      pensDown += 1;
    });
    flat.stroke.mockImplementation(() => {
      lastFrame = pensDown;
    });
    const canvas = canvasWith({ webgl: null, flat });
    Object.defineProperty(canvas, 'clientWidth', { value: 300 });
    Object.defineProperty(canvas, 'clientHeight', { value: 150 });
    const stop = startFace(canvas, {
      look: () => 'idle',
      levels: () => null,
      reduced: () => false,
      stillAt: () => 1,
      sign: () => REFUSED,
      rest: () => ({ kind: 'line' }),
      lineColor: THEME_LINE_COLOR,
    });
    await vi.waitFor(() => {
      expect(flat.stroke).toHaveBeenCalled();
    });
    expect(canvas.dataset.sign).toBe('drawing');
    expect(lastFrame).toBe(SIGNS.refused.strokes.length);
    stop();
  });
});

describe('the face renderer with WebGL', () => {
  it('says it draws with WebGL and paints each frame in two passes: the columns, then the face', async () => {
    const gl = fakeWebgl();
    const canvas = canvasWith({ webgl: gl.context, flat: flatContext() });
    const stop = startFace(canvas, { ...STILL_FACE, sign: () => null });
    expect(canvas.dataset.renderer).toBe('webgl');
    await vi.waitFor(() => {
      expect(gl.calls.get('drawArrays')?.length).toBeGreaterThanOrEqual(2);
    });
    expect((gl.calls.get('drawArrays')?.length ?? 0) % 2).toBe(0);
    expect(uniformSet(gl, 'u_drawing').at(-1)).toBe(0);
    stop();
  });

  it('a sign reaches the face shader as a drawing with its path', async () => {
    const gl = fakeWebgl();
    const canvas = canvasWith({ webgl: gl.context, flat: flatContext() });
    Object.defineProperty(canvas, 'clientWidth', { value: 300 });
    Object.defineProperty(canvas, 'clientHeight', { value: 150 });
    const stop = startFace(canvas, { ...STILL_FACE, sign: () => REFUSED });
    await vi.waitFor(() => {
      expect(uniformSet(gl, 'u_drawing')).toContain(1);
    });
    expect(canvas.dataset.sign).toBe('drawing');
    expect(gl.calls.get('uniform4fv')?.length).toBeGreaterThan(0);
    stop();
  });

  it('stopping the face releases its programs, buffer, texture and framebuffer', () => {
    const gl = fakeWebgl();
    const canvas = canvasWith({ webgl: gl.context, flat: flatContext() });
    const stop = startFace(canvas, { ...STILL_FACE, sign: () => null });
    stop();
    expect(gl.calls.get('deleteProgram')).toHaveLength(2);
    expect(gl.calls.get('deleteBuffer')).toHaveLength(1);
    expect(gl.calls.get('deleteTexture')).toHaveLength(1);
    expect(gl.calls.get('deleteFramebuffer')).toHaveLength(1);
  });

  it('a shader that does not compile falls back to the line and says why in the console', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const gl = fakeWebgl({ getShaderParameter: () => false });
    const canvas = canvasWith({ webgl: gl.context, flat: flatContext() });
    const stop = startFace(canvas, { ...STILL_FACE, sign: () => null });
    expect(canvas.dataset.renderer).toBe('line');
    expect(warn).toHaveBeenCalledWith('the face shader did not compile', 'syntax error');
    stop();
  });

  it('a program that does not link falls back to the line', () => {
    const gl = fakeWebgl({ getProgramParameter: () => false });
    const canvas = canvasWith({ webgl: gl.context, flat: flatContext() });
    const stop = startFace(canvas, { ...STILL_FACE, sign: () => null });
    expect(canvas.dataset.renderer).toBe('line');
    stop();
  });

  it('without float textures, or with an incomplete framebuffer, it falls back to the line', () => {
    for (const answers of [
      { getExtension: () => null },
      { checkFramebufferStatus: () => 'FRAMEBUFFER_UNSUPPORTED' },
    ]) {
      const gl = fakeWebgl(answers);
      const canvas = canvasWith({ webgl: gl.context, flat: flatContext() });
      const stop = startFace(canvas, { ...STILL_FACE, sign: () => null });
      expect(canvas.dataset.renderer).toBe('line');
      stop();
      vi.restoreAllMocks();
    }
  });
});
