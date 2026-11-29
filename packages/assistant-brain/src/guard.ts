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
export type InputRewrite =
  | { kind: 'unchanged' }
  | { kind: 'rewritten'; input: Record<string, unknown> }
  | { kind: 'refused'; reason: string };
export type RewriteInput = (call: ToolCall) => Promise<InputRewrite>;
export type AfterTool = (call: ToolCall, response: unknown) => unknown;

export interface ScreeningOptions {
  gate: GatePort;
  factsOf: FactsOf | null;
  beforeGate?: BeforeGate | null;
  rewriteInput?: RewriteInput | null;
}

const REFUSAL_INSTRUCTIONS: Readonly<Partial<Record<string, string>>> = {
  blind_typing:
    'Refused by the assistant gate (blind_typing): it does not know where this text goes. Read the page (read_page, find or browser_snapshot), click the field by its ref, then type.',
  unknown_page:
    'Refused by the assistant gate (unknown_page): the address of this tab is not known. Call tabs_context_mcp first, then type.',
};

const NO_PROMPT_ANSWERED =
  'No permission prompt is answered here. The assistant gate decides every call before this point.';
const SKILL_SHELL_REFUSED = 'Skills do not run shell commands in the assistant session.';

function allow(updatedInput: Record<string, unknown> | null = null): HookJSONOutput {
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'allow',
      permissionDecisionReason: 'Released by the assistant gate.',
      ...(updatedInput === null ? {} : { updatedInput }),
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
      if (outcome.detail !== undefined) {
        return `Refused by the assistant gate (${outcome.reason}): ${outcome.detail} Tell the person; never pick a value they did not ask for.`;
      }
      return (
        REFUSAL_INSTRUCTIONS[outcome.reason] ??
        `Refused by the assistant gate (${outcome.reason}). Do not try another way to do the same thing.`
      );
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

export function screenEveryToolCall(options: ScreeningOptions): HookCallback {
  const { gate, factsOf, beforeGate = null, rewriteInput = null } = options;
  return async (input) => {
    if (input.hook_event_name !== 'PreToolUse') return {};
    const call: ToolCall = { toolName: input.tool_name, input: input.tool_input };
    const held = beforeGate ? await beforeGate(call) : null;
    if (held !== null) return deny(held);
    const facts = factsOf ? await factsOf(call) : NO_FACTS;
    const outcome = await gate.screen(call, facts);
    if (outcome.verdict !== 'run') return deny(messageForTheModel(call.toolName, outcome));
    const rewrite = rewriteInput ? await rewriteInput(call) : { kind: 'unchanged' as const };
    if (rewrite.kind === 'refused') return deny(rewrite.reason);
    return allow(rewrite.kind === 'rewritten' ? rewrite.input : null);
  };
}

export function observeEveryToolResult(afterTool: AfterTool): HookCallback {
  return (input) => {
    if (input.hook_event_name !== 'PostToolUse') return Promise.resolve({});
    const replaced = afterTool(
      { toolName: input.tool_name, input: input.tool_input },
      input.tool_response,
    );
    if (replaced === undefined) return Promise.resolve({});
    return Promise.resolve({
      hookSpecificOutput: { hookEventName: 'PostToolUse', updatedToolOutput: replaced },
    });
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
