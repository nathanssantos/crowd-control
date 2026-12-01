import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useMeasuredHeight } from './useMeasuredHeight.ts';

const SETTLE_MS = 120;
const observers: { fire: () => void; disconnected: boolean }[] = [];

class ControlledResizeObserver {
  private readonly entry: { fire: () => void; disconnected: boolean };
  constructor(callback: () => void) {
    this.entry = { fire: callback, disconnected: false };
    observers.push(this.entry);
  }
  observe() {
    return undefined;
  }
  unobserve() {
    return undefined;
  }
  disconnect() {
    this.entry.disconnected = true;
  }
}

function Measured() {
  const [ref, height] = useMeasuredHeight<HTMLDivElement>();
  return (
    <div ref={ref} data-testid="measured">
      {String(height)}
    </div>
  );
}

let height = 0;

beforeEach(() => {
  observers.length = 0;
  height = 120;
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', ControlledResizeObserver);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() =>
    DOMRect.fromRect({ width: 744, height }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the measured height of what sits below the controls', () => {
  it('is read on the first render, before any resize', () => {
    render(<Measured />);
    expect(screen.getByTestId('measured')).toHaveTextContent('120');
  });

  it('follows a change only after it settles, so a burst of resizes moves the face once', () => {
    render(<Measured />);
    height = 300;
    act(() => {
      observers[0]?.fire();
      vi.advanceTimersByTime(SETTLE_MS - 1);
    });
    expect(screen.getByTestId('measured')).toHaveTextContent('120');
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByTestId('measured')).toHaveTextContent('300');
  });

  it('stops observing when it leaves the page', () => {
    const { unmount } = render(<Measured />);
    unmount();
    expect(observers[0]?.disconnected).toBe(true);
  });
});
