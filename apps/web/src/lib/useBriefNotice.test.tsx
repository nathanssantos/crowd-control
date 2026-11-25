import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useBriefNotice } from './useBriefNotice.ts';

function Notice() {
  const notice = useBriefNotice(1000);
  return (
    <>
      <button onClick={notice.show}>show</button>
      {notice.shown ? <p>shown</p> : null}
    </>
  );
}

describe('a notice that stays for a moment', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows when asked and leaves by itself', () => {
    render(<Notice />);
    expect(screen.queryByText('shown')).toBeNull();
    act(() => {
      screen.getByRole('button').click();
    });
    expect(screen.getByText('shown')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByText('shown')).toBeNull();
  });

  it('asked again before it leaves, it stays for the whole time again', () => {
    render(<Notice />);
    act(() => {
      screen.getByRole('button').click();
    });
    act(() => {
      vi.advanceTimersByTime(800);
    });
    act(() => {
      screen.getByRole('button').click();
    });
    act(() => {
      vi.advanceTimersByTime(800);
    });
    expect(screen.getByText('shown')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.queryByText('shown')).toBeNull();
  });
});
