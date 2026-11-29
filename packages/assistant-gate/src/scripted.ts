import type {
  CheckerDecision,
  JudgeVerdict,
  RelayAnswer,
  UserUtterance,
} from '@crowd-control/protocol';
import type { CheckedCall, Checker, Judge, JudgeItem, PersonWords, RelayCheck } from './gate.ts';

export type JudgeScript = (
  items: readonly JudgeItem[],
  utterance: UserUtterance,
) => readonly JudgeVerdict[];

export interface ScriptedJudge extends Judge {
  readonly calls: { items: readonly JudgeItem[]; utterance: UserUtterance }[];
}

export function createScriptedJudge(script: JudgeScript): ScriptedJudge {
  const calls: ScriptedJudge['calls'] = [];
  return {
    calls,
    decide(items, utterance) {
      calls.push({ items, utterance });
      return Promise.resolve(script(items, utterance));
    },
  };
}

export type RelayScript = (utterance: UserUtterance, requestText: string) => RelayAnswer;

export interface ScriptedRelay extends RelayCheck {
  readonly calls: { utterance: UserUtterance; requestText: string }[];
}

export function createScriptedRelay(script: RelayScript): ScriptedRelay {
  const calls: ScriptedRelay['calls'] = [];
  return {
    calls,
    isFaithfulRelay(utterance, requestText) {
      calls.push({ utterance, requestText });
      return Promise.resolve(script(utterance, requestText));
    },
  };
}

export type CheckerScript = (call: CheckedCall, said: readonly PersonWords[]) => CheckerDecision;

export interface ScriptedChecker extends Checker {
  readonly calls: { call: CheckedCall; said: readonly PersonWords[] }[];
}

export function createScriptedChecker(script: CheckerScript): ScriptedChecker {
  const calls: ScriptedChecker['calls'] = [];
  return {
    calls,
    check(call, said) {
      calls.push({ call, said });
      return Promise.resolve(script(call, said));
    },
  };
}
