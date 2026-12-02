import type { AssistantState, WaitEnd, WaitKind } from '@crowd-control/protocol';
import type { RestingFigure } from './signLayout.ts';
import type { SignId } from './signLibrary.ts';
import { DEFAULT_HOLD_MS, FOLD_MS } from './signMotion.ts';

export type Conversation = 'asleep' | 'open';

export interface FaceState {
  state: AssistantState;
  conversation: Conversation;
  waitingFor?: WaitKind | null;
  waitEnded?: WaitEnd | null;
}

export interface EntrySign {
  id: SignId;
  holdMs: number;
}

export const WAIT_SIGNS: Readonly<Record<WaitKind, SignId>> = {
  permission: 'lock',
  question: 'doubt',
  plan: 'magnifier',
  other: 'attention',
};
export const OWN_WAIT_SIGN: SignId = 'lock';
export const UNLOCK_HOLD_MS = FOLD_MS;

export type FaceRest =
  | { kind: 'line' }
  | { kind: 'stillLine' }
  | { kind: 'figure'; figure: RestingFigure }
  | { kind: 'sign'; id: SignId };

const LINE: FaceRest = { kind: 'line' };
const STILL_LINE: FaceRest = { kind: 'stillLine' };

export function shownStateOf(state: AssistantState, hearingWhileThinking: boolean): AssistantState {
  return state === 'thinking' && hearingWhileThinking ? 'listening' : state;
}

export function restOf(face: FaceState): FaceRest {
  switch (face.state) {
    case 'idle':
      return face.conversation === 'open' ? LINE : STILL_LINE;
    case 'listening':
      return { kind: 'figure', figure: 'listening' };
    case 'thinking':
      return { kind: 'sign', id: 'thinking' };
    case 'speaking':
      return LINE;
    case 'waiting':
      return { kind: 'sign', id: face.waitingFor ? WAIT_SIGNS[face.waitingFor] : OWN_WAIT_SIGN };
    case 'muted':
    case 'handed_over':
    case 'unavailable':
      return { kind: 'figure', figure: 'muted' };
  }
}

export function restKeyOf(rest: FaceRest): string {
  if (rest.kind === 'line') return 'line';
  if (rest.kind === 'stillLine') return 'line:still';
  return rest.kind === 'figure' ? `figure:${rest.figure}` : `sign:${rest.id}`;
}

function unlockedNow(before: FaceState, now: FaceState): boolean {
  const ended = now.waitEnded ?? null;
  const waitedForPermission = before.state === 'waiting' && before.waitingFor === 'permission';
  const stillWaits = now.state === 'waiting' && now.waitingFor === 'permission';
  if (!waitedForPermission || stillWaits || ended === null) return false;
  const fresh = ended.at !== (before.waitEnded ?? null)?.at;
  return fresh && ended.kind === 'permission' && ended.outcome === 'allowed';
}

export function entrySignOf(before: FaceState | null, now: FaceState): EntrySign | null {
  if (before === null) return null;
  if (unlockedNow(before, now)) return { id: 'unlocked', holdMs: UNLOCK_HOLD_MS };
  if (now.state === 'muted' && before.state !== 'muted') {
    return { id: 'refused', holdMs: DEFAULT_HOLD_MS };
  }
  const fellAsleep = before.conversation === 'open' && now.conversation === 'asleep';
  if (now.state === 'idle' && fellAsleep) return { id: 'sleep', holdMs: DEFAULT_HOLD_MS };
  return null;
}
