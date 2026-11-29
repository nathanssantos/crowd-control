import { messageForTheModel, type RunAssistantTool } from '@crowd-control/assistant-brain';
import type { AssistantGate, CallFacts, ToolCall } from '@crowd-control/assistant-gate';
import { assistantToolId } from '@crowd-control/protocol';
import { executeTool, type ToolExecutors } from './tools.ts';

export interface ToolRunner {
  screenedByTheSession: RunAssistantTool;
  fromATerminal: RunAssistantTool;
}

export function createToolRunner(options: {
  gate: Pick<AssistantGate, 'screen'>;
  executors: ToolExecutors;
  factsOf?: (call: ToolCall) => Promise<CallFacts>;
  beforeGate?: (call: ToolCall) => Promise<string | null>;
}): ToolRunner {
  const { gate, executors } = options;
  return {
    screenedByTheSession: (name, input) => executeTool(executors, { name, input }),
    fromATerminal: async (name, input) => {
      const toolName = assistantToolId(name);
      const call = { toolName, input };
      const held = options.beforeGate ? await options.beforeGate(call) : null;
      if (held !== null) return { text: held, isError: true };
      const facts = options.factsOf ? await options.factsOf(call) : undefined;
      const outcome = await gate.screen(call, facts);
      if (outcome.verdict !== 'run') {
        return { text: messageForTheModel(toolName, outcome), isError: true };
      }
      return executeTool(executors, { name, input });
    },
  };
}
