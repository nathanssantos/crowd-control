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
