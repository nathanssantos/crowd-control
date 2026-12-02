import { describe, expect, it } from 'vitest';
import type { WaitEnd } from '@crowd-control/protocol';
import { DEFAULT_HOLD_MS, FOLD_MS } from './signMotion.ts';
import {
  entrySignOf,
  type FaceState,
  restKeyOf,
  restOf,
  shownStateOf,
  UNLOCK_HOLD_MS,
} from './stateShapes.ts';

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

describe('the sign of what Claude Code waits for in its terminal', () => {
  it.each([
    ['permission', 'sign:lock'],
    ['question', 'sign:doubt'],
    ['plan', 'sign:magnifier'],
    ['other', 'sign:attention'],
    [null, 'sign:lock'],
  ] as const)('waiting for %s rests as %s', (waitingFor, key) => {
    expect(restKeyOf(restOf({ state: 'waiting', conversation: 'open', waitingFor }))).toBe(key);
  });

  it('the kind of a wait changes nothing while the face is not waiting', () => {
    expect(
      restKeyOf(restOf({ state: 'thinking', conversation: 'open', waitingFor: 'question' })),
    ).toBe('sign:thinking');
  });
});

describe('the padlock opening when the person allows a permission', () => {
  const ended = (outcome: WaitEnd['outcome'], kind: WaitEnd['kind'] = 'permission'): WaitEnd => ({
    kind,
    outcome,
    at: '2026-12-02T20:00:03.000Z',
  });
  const waiting: FaceState = { state: 'waiting', conversation: 'open', waitingFor: 'permission' };
  const goesOn = (waitEnded: WaitEnd | null): FaceState => ({
    state: 'thinking',
    conversation: 'open',
    waitingFor: null,
    waitEnded,
  });

  it('allowed: the padlock opens for about one fold before the next state', () => {
    expect(entrySignOf(waiting, goesOn(ended('allowed')))).toEqual({
      id: 'unlocked',
      holdMs: UNLOCK_HOLD_MS,
    });
    expect(UNLOCK_HOLD_MS).toBe(FOLD_MS);
  });

  it('refused, left with Esc, or an end with no answer: the face just leaves the padlock', () => {
    expect(entrySignOf(waiting, goesOn(ended('refused')))).toBeNull();
    expect(entrySignOf(waiting, goesOn(ended('left')))).toBeNull();
    expect(entrySignOf(waiting, goesOn(null))).toBeNull();
    expect(entrySignOf(waiting, { ...goesOn(ended('left')), state: 'idle' })).toBeNull();
  });

  it('an approval already shown, a question answered or a plan approved never open it', () => {
    const shown = ended('allowed');
    expect(entrySignOf({ ...waiting, waitEnded: shown }, goesOn(shown))).toBeNull();
    expect(
      entrySignOf({ ...waiting, waitingFor: 'question' }, goesOn(ended('allowed', 'question'))),
    ).toBeNull();
    expect(
      entrySignOf({ ...waiting, waitingFor: 'plan' }, goesOn(ended('allowed', 'plan'))),
    ).toBeNull();
  });
});

describe('the short sign when a state begins', () => {
  it('muting opens with the crossed sign', () => {
    expect(
      entrySignOf(
        { state: 'idle', conversation: 'open' },
        { state: 'muted', conversation: 'open' },
      ),
    ).toEqual({ id: 'refused', holdMs: DEFAULT_HOLD_MS });
  });

  it('closing the conversation at rest opens with the sleep sign', () => {
    expect(
      entrySignOf(
        { state: 'idle', conversation: 'open' },
        { state: 'idle', conversation: 'asleep' },
      ),
    ).toEqual({ id: 'sleep', holdMs: DEFAULT_HOLD_MS });
    expect(
      entrySignOf(
        { state: 'speaking', conversation: 'open' },
        { state: 'idle', conversation: 'asleep' },
      ),
    ).toEqual({ id: 'sleep', holdMs: DEFAULT_HOLD_MS });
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
