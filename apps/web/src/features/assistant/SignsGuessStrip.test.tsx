import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignsGuessStrip } from './SignsGuessStrip.tsx';

const FACES = { levels: { current: null }, reducedMotion: true, stateShapes: true };
const STATE_ORDER = ['asleep', 'awake', 'listening', 'thinking', 'speaking', 'waiting', 'muted'];

function shownOrder(): (string | null)[] {
  return Array.from(document.querySelectorAll('[data-guess]'), (face) =>
    face.getAttribute('data-guess'),
  );
}

const FRAME_MS = 16;

function startedFaces(): number {
  return document.querySelectorAll('[data-guess] canvas').length;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the guessing strip of the signs gallery', () => {
  it('shows one face per state, in the fixed order and without names', () => {
    render(<SignsGuessStrip {...FACES} stillAt={null} />);
    expect(shownOrder()).toEqual(STATE_ORDER);
    expect(screen.queryByText('Ouvindo')).toBeNull();
  });

  it('the switch shows the name under each face', async () => {
    const user = userEvent.setup();
    render(<SignsGuessStrip {...FACES} stillAt={0} />);
    await user.click(screen.getByText('Mostrar os nomes'));
    expect(screen.getByText('Pronto, dormindo')).toBeInTheDocument();
    expect(screen.getByText('No mudo')).toBeInTheDocument();
  });

  it('shuffling changes the order and keeps every state once', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const user = userEvent.setup();
    render(<SignsGuessStrip {...FACES} stillAt={null} />);
    await user.click(screen.getByRole('button', { name: 'Embaralhar' }));
    expect(shownOrder()).toEqual([...STATE_ORDER.slice(1), 'asleep']);
  });

  it('starts one face per frame, so the faces never all start in the same frame', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    render(<SignsGuessStrip {...FACES} stillAt={0} />);
    expect(startedFaces()).toBe(0);
    for (const [index] of STATE_ORDER.entries()) {
      act(() => {
        vi.advanceTimersByTime(FRAME_MS);
      });
      expect(startedFaces()).toBe(index + 1);
    }
    act(() => {
      vi.advanceTimersByTime(FRAME_MS);
    });
    expect(startedFaces()).toBe(STATE_ORDER.length);
  });
});
