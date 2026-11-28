import type { CanUseTool, HookCallback, HookJSONOutput } from '@anthropic-ai/claude-agent-sdk';
import type {
  AssistantGate,
  CallFacts,
  ScreenOutcome,
  ToolCall,
} from '@crowd-control/assistant-gate';
import { NO_FACTS } from '@crowd-control/assistant-gate';

export type GatePort = Pick<AssistantGate, 'startTurn' | 'screen' | 'setConnectorTools'>;
export type FactsOf = (call: ToolCall) => Promise<CallFacts>;
export type BeforeGate = (call: ToolCall) => Promise<string | null>;

const NO_PROMPT_ANSWERED =
  'No permission prompt is answered here. The assistant gate decides every call before this point.';
const SKILL_SHELL_REFUSED = 'Skills do not run shell commands in the assistant session.';

function allow(): HookJSONOutput {
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'allow',
      permissionDecisionReason: 'Released by the assistant gate.',
    },
  };
}

function deny(reason: string): HookJSONOutput {
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  };
}

export function messageForTheModel(toolName: string, outcome: ScreenOutcome): string {
  switch (outcome.verdict) {
    case 'run':
      return 'Released by the assistant gate.';
    case 'refused':
      return `Refused by the assistant gate (${outcome.reason}). Do not try another way to do the same thing.`;
    case 'hand_off':
      return `Only the person answers this, on the screen. To help, call ${outcome.handOff.toolName} with ${JSON.stringify(outcome.handOff.input)}.`;
    case 'held': {
      const { item } = outcome;
      if (item.state === 'approved' && item.toolName !== toolName) {
        return `Item ${item.id} is approved. To run it, call ${item.toolName} with exactly ${JSON.stringify(item.payload)}.`;
      }
      return `Held for the person as item ${item.id}: ${item.summary}. Nothing you write approves it. Wait for a later message that says it was approved.`;
    }
  }
}

export function screenEveryToolCall(
  gate: GatePort,
  factsOf: FactsOf | null,
  beforeGate: BeforeGate | null = null,
): HookCallback {
  return async (input) => {
    if (input.hook_event_name !== 'PreToolUse') return {};
    const call: ToolCall = { toolName: input.tool_name, input: input.tool_input };
    const held = beforeGate ? await beforeGate(call) : null;
    if (held !== null) return deny(held);
    const facts = factsOf ? await factsOf(call) : NO_FACTS;
    const outcome = await gate.screen(call, facts);
    return outcome.verdict === 'run' ? allow() : deny(messageForTheModel(call.toolName, outcome));
  };
}

export const refuseEveryPrompt: CanUseTool = () =>
  Promise.resolve({ behavior: 'deny', message: NO_PROMPT_ANSWERED });

export const refuseSkillShell: HookCallback = () =>
  Promise.resolve({
    hookSpecificOutput: {
      hookEventName: 'PreSkillShellCommand',
      permissionDecision: 'deny',
      permissionDecisionReason: SKILL_SHELL_REFUSED,
    },
  });
