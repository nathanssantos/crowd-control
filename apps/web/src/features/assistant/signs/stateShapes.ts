import type { AssistantState } from '@crowd-control/protocol';
import type { RestingFigure } from './signLayout.ts';
import type { SignId } from './signLibrary.ts';

export type Conversation = 'asleep' | 'open';

export interface FaceState {
  state: AssistantState;
  conversation: Conversation;
}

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
      return { kind: 'sign', id: 'lock' };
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

export function entrySignOf(before: FaceState | null, now: FaceState): SignId | null {
  if (before === null) return null;
  if (now.state === 'muted' && before.state !== 'muted') return 'refused';
  const fellAsleep = before.conversation === 'open' && now.conversation === 'asleep';
  if (now.state === 'idle' && fellAsleep) return 'sleep';
  return null;
}
