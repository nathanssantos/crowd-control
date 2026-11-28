import {
  createSdkMcpServer,
  type McpSdkServerConfigWithInstance,
  tool,
} from '@anthropic-ai/claude-agent-sdk';
import {
  ASSISTANT_TOOL_SERVER,
  type AssistantToolName,
  assistantToolInputSchemas,
} from '@crowd-control/protocol';

export interface ToolAnswer {
  text: string;
  isError: boolean;
}

export type RunAssistantTool = (
  name: AssistantToolName,
  input: Record<string, unknown>,
) => Promise<ToolAnswer>;

export const ASSISTANT_TOOL_DESCRIPTIONS: Readonly<Record<AssistantToolName, string>> = {
  read_situation: 'Read the whole situation of the projects, sessions, loops and accounts.',
  read_session: 'Read the state of one session and what it waits for.',
  read_loop: 'Read one loop of a project.',
  read_pendings: 'Read what waits for the person in one project.',
  read_setup: 'Read the setup diagnosis of a project or of the machine.',
  read_memory: 'Read what the person asked you to remember.',
  slack_read: 'Read a Slack channel.',
  teams_read: 'Read a Teams chat.',
  open_app: 'Open an application on the Mac.',
  list_windows: 'List the open windows.',
  focus_window: 'Bring a window to the front.',
  focus_terminal: 'Bring the terminal of a session to the front.',
  notify: 'Show a system notification.',
  ask_you: 'Ask the person to do something only they can do, and wait for them.',
  loop_pause: 'Pause a loop.',
  loop_resume: 'Resume a loop.',
  browser_navigate: 'Open a page in the browser.',
  browser_read: 'Read the page open in the browser.',
  mute: 'Mute the assistant: it stops hearing.',
  stop_speaking: 'Stop speaking now.',
  quiet_mode: 'Turn the silent mode on or off: answers go to the screen only.',
  slack_send: 'Send a Slack message. Needs the person’s authorization.',
  teams_send: 'Send a Teams message. Needs the person’s authorization.',
  publish: 'Publish a delivery. Needs the person’s authorization.',
  merge: 'Merge a pull request. Needs the person’s authorization.',
  log_hours: 'Log hours on a card. Needs the person’s authorization.',
  memory_write: 'Remember something the person said. Needs the person’s authorization.',
  setting_change: 'Change one of your own settings. Needs the person’s authorization.',
  setting_undo: 'Undo the last change of your own settings. Needs the person’s authorization.',
  loop_set_mode: 'Change the mode of a loop. Needs the person’s authorization.',
  browser_click: 'Click on the open page. Needs the person’s authorization.',
  browser_type: 'Type on the open page. Needs the person’s authorization.',
  browser_submit: 'Submit a form on the open page. Needs the person’s authorization.',
  agent_request: 'Send a request to the agent of a session that waits for one.',
  agent_answer: 'Pass the person’s answer to a session that asked a question.',
  agent_permission: 'A session asks for permission: only the person answers it, on the screen.',
  deploy: 'Deploy to an environment. Only the person approves it, on the screen.',
  delete: 'Delete something. With no way back, only the person approves it, on the screen.',
};

export const ASSISTANT_TOOL_NAMES = Object.keys(assistantToolInputSchemas) as AssistantToolName[];

export function assistantToolDefinitions(run: RunAssistantTool) {
  return ASSISTANT_TOOL_NAMES.map((name) =>
    tool(
      name,
      ASSISTANT_TOOL_DESCRIPTIONS[name],
      assistantToolInputSchemas[name].shape,
      async (input) => {
        const answer = await run(name, input);
        return { content: [{ type: 'text' as const, text: answer.text }], isError: answer.isError };
      },
    ),
  );
}

export function createAssistantToolServer(run: RunAssistantTool): McpSdkServerConfigWithInstance {
  return createSdkMcpServer({
    name: ASSISTANT_TOOL_SERVER,
    version: '0.0.0',
    tools: assistantToolDefinitions(run),
  });
}
