import { afterEach, describe, expect, it, vi } from 'vitest';
import { lineScaleOf, startFace } from './faceRenderer.ts';
import { SIGNS } from './signs/signLibrary.ts';
import { DEFAULT_HOLD_MS, type FaceSign } from './signs/signMotion.ts';
import { faceColorsFrom, THEME_LINE_COLOR } from './tokenColors.ts';

const TEAL = 'rgb(0, 128, 128)';
const WARM_UP_DRAWS = 4;
const FEW_FRAMES_MS = 100;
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

function lookASet(gl: FakeGl): unknown[][] {
  return (gl.calls.get('uniform3f') ?? [])
    .filter(([location]) => (location as { name: string } | null)?.name === 'u_lookA')
    .map(([, ...weights]) => weights);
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

const SLEEP: FaceSign = { kind: 'symbol', id: 'sleep', holdMs: DEFAULT_HOLD_MS };
const ASLEEP_FACE = { ...STILL_FACE, rest: () => ({ kind: 'stillLine' as const }) };

describe('the face asleep', () => {
  it('rests on the plain line with no wave at all, while awake the same line breathes', async () => {
    const asleep = fakeWebgl();
    const stopAsleep = startFace(canvasWith({ webgl: asleep.context, flat: flatContext() }), {
      ...ASLEEP_FACE,
      sign: () => null,
    });
    await vi.waitFor(() => {
      expect(lookASet(asleep).length).toBeGreaterThanOrEqual(2);
    });
    expect(lookASet(asleep).at(-1)).toEqual([0, 0, 0]);
    expect(uniformSet(asleep, 'u_drawing').at(-1)).toBe(0);
    stopAsleep();
    const awake = fakeWebgl();
    const stopAwake = startFace(canvasWith({ webgl: awake.context, flat: flatContext() }), {
      ...STILL_FACE,
      sign: () => null,
    });
    await vi.waitFor(() => {
      expect(lookASet(awake).length).toBeGreaterThanOrEqual(2);
    });
    expect(lookASet(awake).at(-1)).toEqual([1, 0, 0]);
    stopAwake();
  });

  it('opened asleep, the line is still from the first frame', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
    const gl = fakeWebgl();
    const canvas = canvasWith({ webgl: gl.context, flat: flatContext() });
    const stop = startFace(canvas, { ...ASLEEP_FACE, stillAt: () => null, sign: () => null });
    vi.advanceTimersByTime(50);
    expect(lookASet(gl).length).toBeGreaterThan(0);
    expect(new Set(lookASet(gl).map(([idle]) => idle))).toEqual(new Set([0]));
    stop();
    vi.useRealTimers();
  });

  it('falling asleep, the z z sign keeps the look it always had, and the line goes still once it folds back', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
    const gl = fakeWebgl();
    const canvas = canvasWith({ webgl: gl.context, flat: flatContext() });
    let asleep = false;
    const stop = startFace(canvas, {
      ...STILL_FACE,
      reduced: () => false,
      stillAt: () => null,
      sign: () => (asleep ? SLEEP : null),
      rest: () => (asleep ? { kind: 'stillLine' as const } : { kind: 'line' as const }),
    });
    vi.advanceTimersByTime(200);
    asleep = true;
    vi.advanceTimersByTime(800);
    expect(canvas.dataset.showing).toBe('sleep');
    expect(lookASet(gl).map(([idle]) => idle)).toEqual(lookASet(gl).map(() => 1));
    vi.advanceTimersByTime(3000);
    expect(canvas.dataset.sign).toBe('none');
    const idle = lookASet(gl).at(-1)?.[0] as number;
    expect(idle).toBeLessThan(0.001);
    stop();
    vi.useRealTimers();
  });

  it('without WebGL, the asleep line is drawn level from edge to edge', async () => {
    const flat = flatContext();
    const canvas = canvasWith({ webgl: null, flat });
    Object.defineProperty(canvas, 'clientWidth', { value: 300 });
    Object.defineProperty(canvas, 'clientHeight', { value: 150 });
    const stop = startFace(canvas, { ...ASLEEP_FACE, sign: () => null });
    await vi.waitFor(() => {
      expect(flat.lineTo).toHaveBeenCalled();
    });
    const heights = new Set(flat.lineTo.mock.calls.map(([, y]) => y as number));
    expect(heights).toEqual(new Set([75]));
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
      expect(gl.calls.get('drawArrays')?.length).toBeGreaterThanOrEqual(WARM_UP_DRAWS + 2);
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

  it('starting the face draws once with each of its four programs, before any frame', () => {
    const gl = fakeWebgl();
    const canvas = canvasWith({ webgl: gl.context, flat: flatContext() });
    const stop = startFace(canvas, { ...STILL_FACE, sign: () => null });
    expect(gl.calls.get('drawArrays')).toHaveLength(WARM_UP_DRAWS);
    expect(new Set(gl.calls.get('useProgram')?.map(([program]) => program))).toHaveProperty(
      'size',
      WARM_UP_DRAWS,
    );
    stop();
  });

  it('a still face draws its frame once and again only when what it shows changes', async () => {
    const gl = fakeWebgl();
    const canvas = canvasWith({ webgl: gl.context, flat: flatContext() });
    let sign: FaceSign | null = null;
    const stop = startFace(canvas, { ...STILL_FACE, sign: () => sign });
    const draws = () => gl.calls.get('drawArrays')?.length ?? 0;
    await vi.waitFor(() => {
      expect(draws()).toBe(WARM_UP_DRAWS + 2);
    });
    await new Promise((resolve) => setTimeout(resolve, FEW_FRAMES_MS));
    expect(draws()).toBe(WARM_UP_DRAWS + 2);
    sign = REFUSED;
    await vi.waitFor(() => {
      expect(draws()).toBe(WARM_UP_DRAWS + 4);
    });
    stop();
  });

  it('a moving face draws every frame', async () => {
    const gl = fakeWebgl();
    const canvas = canvasWith({ webgl: gl.context, flat: flatContext() });
    const stop = startFace(canvas, { ...STILL_FACE, stillAt: () => null, sign: () => null });
    await vi.waitFor(() => {
      expect(gl.calls.get('drawArrays')?.length).toBeGreaterThanOrEqual(6);
    });
    stop();
  });

  it('stopping the face releases its plain and seamed programs, buffer, texture and framebuffer', () => {
    const gl = fakeWebgl();
    const canvas = canvasWith({ webgl: gl.context, flat: flatContext() });
    const stop = startFace(canvas, { ...STILL_FACE, sign: () => null });
    stop();
    expect(gl.calls.get('deleteProgram')).toHaveLength(4);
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

describe('the weight of the line in a window that grows', () => {
  it.each([
    { width: 744, height: 188, weightReferenceSide: null, scale: 1 },
    { width: 1488, height: 600, weightReferenceSide: null, scale: 1 },
    { width: 616, height: 120, weightReferenceSide: 188, scale: 1 },
    { width: 744, height: 188, weightReferenceSide: 188, scale: 1 },
    { width: 1488, height: 376, weightReferenceSide: 188, scale: 2 },
    { width: 470, height: 1104, weightReferenceSide: 188, scale: 2.5 },
    { width: 300, height: 300, weightReferenceSide: 0, scale: 1 },
  ])(
    'a face $width x $height px against a $weightReferenceSide px side draws the line $scale times as thick',
    ({ width, height, weightReferenceSide, scale }) => {
      expect(lineScaleOf({ width, height, weightReferenceSide })).toBeCloseTo(scale);
    },
  );

  function grownCanvas(contexts: { webgl: unknown; flat: unknown }) {
    const canvas = canvasWith(contexts);
    Object.defineProperty(canvas, 'clientWidth', { value: 1488 });
    Object.defineProperty(canvas, 'clientHeight', { value: 376 });
    return canvas;
  }

  it('with WebGL, the line, its glow and its reach grow with the smaller side of the face over the reference', async () => {
    const gl = fakeWebgl();
    const stop = startFace(grownCanvas({ webgl: gl.context, flat: flatContext() }), {
      ...STILL_FACE,
      sign: () => null,
      weightReferenceSide: 188,
    });
    await vi.waitFor(() => {
      expect(uniformSet(gl, 'u_lineUnit').length).toBeGreaterThan(0);
    });
    expect(uniformSet(gl, 'u_lineUnit').at(-1)).toBe(2);
    stop();
  });

  it('without a reference the same tall canvas keeps the line of one pixel per pixel', async () => {
    const gl = fakeWebgl();
    const stop = startFace(grownCanvas({ webgl: gl.context, flat: flatContext() }), {
      ...STILL_FACE,
      sign: () => null,
    });
    await vi.waitFor(() => {
      expect(uniformSet(gl, 'u_lineUnit').length).toBeGreaterThan(0);
    });
    expect(uniformSet(gl, 'u_lineUnit').at(-1)).toBe(1);
    stop();
  });

  it('without WebGL, the fallback line grows the same way', async () => {
    const flat = flatContext();
    const stop = startFace(grownCanvas({ webgl: null, flat }), {
      ...STILL_FACE,
      sign: () => null,
      weightReferenceSide: 188,
    });
    await vi.waitFor(() => {
      expect(flat.stroke).toHaveBeenCalled();
    });
    expect(flat.lineWidth).toBe(3);
    stop();
  });
});

describe('the weight of the line in a window taller than wide', () => {
  it('follows the width, the smaller side, so a stretched face does not get a thicker line than its drawing', async () => {
    const gl = fakeWebgl();
    const canvas = canvasWith({ webgl: gl.context, flat: flatContext() });
    Object.defineProperty(canvas, 'clientWidth', { value: 376 });
    Object.defineProperty(canvas, 'clientHeight', { value: 1104 });
    const stop = startFace(canvas, { ...STILL_FACE, sign: () => null, weightReferenceSide: 188 });
    await vi.waitFor(() => {
      expect(uniformSet(gl, 'u_lineUnit').length).toBeGreaterThan(0);
    });
    expect(uniformSet(gl, 'u_lineUnit').at(-1)).toBe(2);
    stop();
  });
});
