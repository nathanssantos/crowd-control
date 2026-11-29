import type {
  CheckerDecision,
  JudgeVerdict,
  RelayAnswer,
  UserUtterance,
} from '@crowd-control/protocol';
import type { Checker, CheckRequest, Judge, JudgeItem, RelayCheck } from './gate.ts';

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

export type CheckerScript = (request: CheckRequest) => CheckerDecision;

export interface ScriptedChecker extends Checker {
  readonly calls: CheckRequest[];
}

export function createScriptedChecker(script: CheckerScript): ScriptedChecker {
  const calls: CheckRequest[] = [];
  return {
    calls,
    check(request) {
      calls.push(request);
      return Promise.resolve(script(request));
    },
  };
}
