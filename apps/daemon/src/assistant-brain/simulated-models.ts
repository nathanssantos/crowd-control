import type { AssistantBrain } from '@crowd-control/assistant-brain';
import {
  createScriptedChecker,
  createScriptedJudge,
  createScriptedRelay,
} from '@crowd-control/assistant-gate';
import type { AssistantBrainServicesOptions } from './services.ts';
import { spokenFallback } from './spoken-answer.ts';

const NO_CONTEXT = { totalTokens: 0, categories: [], mcpTools: [] };

const silentSession: AssistantBrain = {
  send: () => undefined,
  contextUsage: () => Promise.resolve(NO_CONTEXT),
  cancel: () => Promise.resolve(),
  changeModel: () => Promise.resolve(),
  changeEffort: () => Promise.resolve(),
  changePersona: () => undefined,
  changeAccount: () => undefined,
  close: () => undefined,
};

export function simulatedModels(): Pick<
  AssistantBrainServicesOptions,
  | 'createBrain'
  | 'judge'
  | 'relay'
  | 'checker'
  | 'listMcpServers'
  | 'writeCard'
  | 'writeOwnerCard'
  | 'summarizeAnswer'
> {
  return {
    createBrain: () => silentSession,
    judge: createScriptedJudge(() => []),
    relay: createScriptedRelay(() => 'no'),
    checker: createScriptedChecker(() => 'ask'),
    listMcpServers: () => Promise.resolve([]),
    writeCard: () => Promise.resolve(null),
    writeOwnerCard: () => Promise.resolve(null),
    summarizeAnswer: ({ answer }) => {
      const whole = spokenFallback(answer);
      return Promise.resolve({ spoken: whole.text, leftOut: whole.leftOut });
    },
  };
}
