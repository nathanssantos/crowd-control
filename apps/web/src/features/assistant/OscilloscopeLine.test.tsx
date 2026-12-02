import type { WaitEnd } from '@crowd-control/protocol';
import { render } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OscilloscopeLine, type OscilloscopeLineProps } from './OscilloscopeLine.tsx';
import { FOLD_MS } from './signs/signMotion.ts';
import { UNLOCK_HOLD_MS } from './signs/stateShapes.ts';

const PAINTED = [1, 1, 1, 255];

function flatContext() {
  return {
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    getImageData: () => ({ data: new Uint8ClampedArray(PAINTED) }),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0,
  };
}

const WAITING: Partial<OscilloscopeLineProps> = { state: 'waiting', waitingFor: 'permission' };

function ended(outcome: WaitEnd['outcome'], at: string): Partial<OscilloscopeLineProps> {
  return {
    state: 'thinking',
    waitingFor: null,
    waitEnded: { kind: 'permission', outcome, at },
  };
}

function line(props: Partial<OscilloscopeLineProps>) {
  return (
    <OscilloscopeLine
      state="idle"
      levels={createRef()}
      reducedMotion={false}
      lineColor="#ffffff"
      {...props}
    />
  );
}

function canvas(): HTMLCanvasElement {
  const found = document.querySelector('canvas');
  if (found === null) throw new Error('no face line');
  return found;
}

function shownDuring(totalMs: number): Set<string> {
  const shown = new Set<string>();
  for (let waited = 0; waited < totalMs; waited += 16) {
    vi.advanceTimersByTime(16);
    shown.add(canvas().dataset.showing ?? '');
  }
  return shown;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
    kind === '2d' ? flatContext() : null) as HTMLCanvasElement['getContext']);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the padlock of a permission the terminal waits for', () => {
  it('allowed: the padlock opens, holds for one fold, and only then the dots come', () => {
    const { rerender } = render(line(WAITING));
    shownDuring(FOLD_MS * 2);
    expect(canvas()).toHaveAttribute('data-rest', 'sign:lock');
    rerender(line(ended('allowed', '2026-12-02T20:00:03.000Z')));
    expect(canvas()).toHaveAttribute('data-rest', 'sign:thinking');
    expect(shownDuring(FOLD_MS + UNLOCK_HOLD_MS - 32)).toEqual(new Set(['unlocked']));
    expect(shownDuring(FOLD_MS * 2)).toContain('');
  });

  it('refused or left with Esc: no padlock opens, the line just moves on', () => {
    const { rerender } = render(line(WAITING));
    shownDuring(FOLD_MS * 2);
    rerender(line(ended('refused', '2026-12-02T20:00:03.000Z')));
    expect(shownDuring(FOLD_MS * 3)).not.toContain('unlocked');
    rerender(line(WAITING));
    rerender(line({ ...ended('left', '2026-12-02T20:00:09.000Z'), state: 'idle' }));
    expect(shownDuring(FOLD_MS * 3)).not.toContain('unlocked');
  });
});
