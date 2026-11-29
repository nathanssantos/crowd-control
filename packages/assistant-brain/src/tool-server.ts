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
  read_situation: 'The state of projects, sessions, loops and accounts. Only when asked.',
  read_session: 'One session: its state and what it waits for.',
  read_loop: 'One loop of a project.',
  read_pendings: 'What waits for the person in a project.',
  read_setup: 'The setup diagnosis.',
  read_memory: 'Memory: note null for the index, or a note name.',
  read_project_card: 'The card of a project: what it is and its rules.',
  read_env_names: 'Key names of a project env file, never values.',
  read_rule_source: 'owner_rules, or project_memory of a project (index or a note file).',
  open_session: 'New Claude Code session inside a project, with only the request.',
  read_file: 'Read a file in the projects folder, optional line range.',
  list_folder: 'List a folder in the projects folder.',
  search_files: 'Search a folder by file name or content.',
  slack_read: 'Read a Slack channel.',
  teams_read: 'Read a Teams chat.',
  open_app: 'Open a Mac app.',
  list_windows: 'List open windows.',
  focus_window: 'Bring a window to the front.',
  focus_terminal: 'Bring a session terminal to the front.',
  notify: 'Show a system notification.',
  ask_you: 'Ask the person to do what only they can do, and wait.',
  loop_pause: 'Pause a loop.',
  loop_resume: 'Resume a loop.',
  browser_navigate: 'Open an address in the browser.',
  browser_read: 'Read the open page.',
  mute: 'Stop hearing.',
  stop_speaking: 'Stop speaking now.',
  conversation_open:
    'Open your own conversation in a Claude Code terminal, where the person also sees it as text and can type.',
  conversation_close: 'Close your conversation in the Claude Code terminal and take it back.',
  quiet_mode: 'Silent mode on or off: answers on screen only.',
  wake_diagnose:
    'Wake diagnostics on or off: for 5 minutes, keep in memory what wake listening hears, to find why a call did not wake you.',
  read_wake_heard:
    'What wake listening heard while wake diagnostics are on, and why each did or did not wake you.',
  slack_send: 'Send a Slack message.',
  teams_send: 'Send a Teams message.',
  publish: 'Publish a delivery.',
  merge: 'Merge a pull request.',
  log_hours: 'Log hours on a card.',
  memory_write: 'Remember the person’s exact words, with the utterance id they came from.',
  memory_correct: 'Replace a memory with the person’s new words and utterance id.',
  memory_remove: 'Remove a memory.',
  memory_undo: 'Undo the last memory change.',
  settings_list:
    'Your settings: value, what each accepts, gate class and when it applies; also voices and models. Optional key.',
  setting_change: 'Change one of your settings by key. The answer gives the previous value.',
  setting_undo: 'Undo the last settings change.',
  loop_set_mode: 'Change a loop mode.',
  browser_click: 'Click on the open page.',
  browser_type: 'Type on the open page.',
  browser_submit: 'Submit a form on the open page.',
  agent_request: 'Send a request to a session that waits for one.',
  agent_answer: 'Pass the person’s answer to a session that asked.',
  agent_permission: 'A session permission prompt: only the person answers, on screen.',
  deploy: 'Deploy to an environment: only the person approves, on screen.',
  delete: 'Delete something.',
};

export const ALWAYS_LOADED_TOOLS: ReadonlySet<AssistantToolName> = new Set([
  'read_situation',
  'read_memory',
  'memory_write',
  'read_project_card',
  'ask_you',
  'open_app',
  'browser_navigate',
  'focus_window',
  'mute',
  'stop_speaking',
  'conversation_open',
  'conversation_close',
  'quiet_mode',
  'agent_request',
  'agent_answer',
  'open_session',
]);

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
      { alwaysLoad: ALWAYS_LOADED_TOOLS.has(name) },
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
