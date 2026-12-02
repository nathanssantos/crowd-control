import { type WaitEnd, type WaitKind, waitKindOf } from '@crowd-control/protocol';
import { QUESTION_TOOL } from '../observation/hook-payload.ts';
import type { PermissionAnswer } from '../observation/permission-answer.ts';
import type { WaitSignal } from './terminal-hook.ts';

export interface WaitNow {
  waitingFor: WaitKind | null;
  waitEnded?: WaitEnd;
}

export interface HookWaits {
  after: (signal: WaitSignal) => WaitNow;
}

interface Asked {
  kind: WaitKind;
  toolName: string | null;
  since: string;
}

export function createHookWaits({
  now,
  answerOf,
}: {
  now: () => Date;
  answerOf: (
    transcriptPath: string,
    wait: { since: string; toolName: string | null },
  ) => PermissionAnswer | null;
}): HookWaits {
  let asked: Asked | null = null;
  return {
    after: (signal) => {
      if (signal.kind === 'asked') {
        const { toolName } = signal;
        const kind = waitKindOf({
          kind: toolName === QUESTION_TOOL ? 'question' : 'permission',
          toolName,
        });
        asked = { kind, toolName, since: now().toISOString() };
        return { waitingFor: kind };
      }
      const ended = asked;
      asked = null;
      if (ended === null) return { waitingFor: null };
      const answer =
        signal.answered && signal.transcriptPath !== null
          ? answerOf(signal.transcriptPath, ended)
          : null;
      const outcome = signal.answered ? (answer ?? 'allowed') : 'left';
      return {
        waitingFor: null,
        waitEnded: { kind: ended.kind, outcome, at: now().toISOString() },
      };
    },
  };
}
