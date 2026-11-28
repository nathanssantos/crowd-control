import { afterEach, describe, expect, it, vi } from 'vitest';
import { startFace } from './faceRenderer.ts';
import { faceColorsFrom } from './tokenColors.ts';

function flatContext() {
  const context = {
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    getImageData: () => ({
      data: new Uint8ClampedArray(
        context.fillStyle.includes('attention') ? [255, 153, 0, 255] : [51, 102, 255, 255],
      ),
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
    });
    expect(canvas.dataset.renderer).toBe('none');
    stop();
  });

  it('the colors come from the tokens of the theme', () => {
    canvasWith({ webgl: null, flat: flatContext() });
    expect(faceColorsFrom(document.body)).toEqual({
      line: [0.2, 0.4, 1],
      ghost: [0.2, 0.4, 1],
      wait: [1, 0.6, 0],
      halo: 1,
    });
    document.documentElement.dataset.theme = 'light';
    expect(faceColorsFrom(document.body).halo).toBe(0.4);
    delete document.documentElement.dataset.theme;
  });

  it('without a way to read colors, the line is drawn in white', () => {
    canvasWith({ webgl: null, flat: null });
    expect(faceColorsFrom(document.body).line).toEqual([1, 1, 1]);
  });

  it('the waiting look draws in amber, the attention color', async () => {
    const flat = flatContext();
    const canvas = canvasWith({ webgl: null, flat });
    const stop = startFace(canvas, {
      look: () => 'waiting',
      levels: () => null,
      reduced: () => false,
    });
    await vi.waitFor(() => {
      expect(flat.stroke).toHaveBeenCalled();
    });
    expect(flat.strokeStyle).toBe('rgb(255 153 0 / 1)');
    stop();
  });
});
