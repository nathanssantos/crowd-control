import { describe, expect, it } from 'vitest';
import { entrySignOf, restKeyOf, restOf, shownStateOf } from './stateShapes.ts';

describe('which shape the line keeps in each state', () => {
  it.each([
    ['idle', 'asleep', 'line:still'],
    ['idle', 'open', 'line'],
    ['listening', 'asleep', 'figure:listening'],
    ['thinking', 'open', 'sign:thinking'],
    ['speaking', 'open', 'line'],
    ['waiting', 'open', 'sign:lock'],
    ['muted', 'open', 'figure:muted'],
    ['unavailable', 'asleep', 'figure:muted'],
    ['handed_over', 'open', 'figure:muted'],
  ] as const)('%s with the conversation %s rests as %s', (state, conversation, key) => {
    expect(restKeyOf(restOf({ state, conversation }))).toBe(key);
  });
});

describe('the short sign when a state begins', () => {
  it('muting opens with the crossed sign', () => {
    expect(
      entrySignOf(
        { state: 'idle', conversation: 'open' },
        { state: 'muted', conversation: 'open' },
      ),
    ).toBe('refused');
  });

  it('closing the conversation at rest opens with the sleep sign', () => {
    expect(
      entrySignOf(
        { state: 'idle', conversation: 'open' },
        { state: 'idle', conversation: 'asleep' },
      ),
    ).toBe('sleep');
    expect(
      entrySignOf(
        { state: 'speaking', conversation: 'open' },
        { state: 'idle', conversation: 'asleep' },
      ),
    ).toBe('sleep');
  });

  it('nothing on the first look, while staying muted, or for the other states', () => {
    expect(entrySignOf(null, { state: 'muted', conversation: 'open' })).toBeNull();
    expect(
      entrySignOf(
        { state: 'muted', conversation: 'open' },
        { state: 'muted', conversation: 'asleep' },
      ),
    ).toBeNull();
    expect(
      entrySignOf(
        { state: 'idle', conversation: 'asleep' },
        { state: 'listening', conversation: 'open' },
      ),
    ).toBeNull();
  });
});

describe('the state the face shows', () => {
  it('thinking while the person speaks shows listening, and thinking again once they stop', () => {
    expect(shownStateOf('thinking', true)).toBe('listening');
    expect(shownStateOf('thinking', false)).toBe('thinking');
  });

  it.each(['idle', 'listening', 'speaking', 'waiting', 'muted'] as const)(
    '%s shows as itself, heard or not',
    (state) => {
      expect(shownStateOf(state, true)).toBe(state);
      expect(shownStateOf(state, false)).toBe(state);
    },
  );
});
