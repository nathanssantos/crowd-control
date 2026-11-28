import { messageForTheModel, type RunAssistantTool } from '@crowd-control/assistant-brain';
import type { AssistantGate } from '@crowd-control/assistant-gate';
import { assistantToolId } from '@crowd-control/protocol';
import { executeTool, type ToolExecutors } from './tools.ts';

export interface ToolRunner {
  screenedByTheSession: RunAssistantTool;
  fromATerminal: RunAssistantTool;
}

export function createToolRunner(options: {
  gate: Pick<AssistantGate, 'screen'>;
  executors: ToolExecutors;
}): ToolRunner {
  const { gate, executors } = options;
  return {
    screenedByTheSession: (name, input) => executeTool(executors, name, input),
    fromATerminal: async (name, input) => {
      const toolName = assistantToolId(name);
      const outcome = await gate.screen({ toolName, input });
      if (outcome.verdict !== 'run') {
        return { text: messageForTheModel(toolName, outcome), isError: true };
      }
      return executeTool(executors, name, input);
    },
  };
}
