import type { AssistantToolInput, AssistantToolName } from '@crowd-control/protocol';
import { settingSpokenIn } from './settings.ts';
import { hostOf } from './url.ts';
import { lastPathPart, spokenName, spokenText } from './spoken.ts';

type EnglishSpeech = { [N in AssistantToolName]: (input: AssistantToolInput<N>) => string };

const name = (text: string) => spokenName(text, 'en');
const quoted = (text: string) => spokenText(text, 'en');

export const ENGLISH_SPEECH: EnglishSpeech = {
  read_situation: () => 'Read the situation of the projects',
  read_session: () => 'Read the end of a Claude Code conversation',
  read_loop: ({ scope }) => `Read the loop ${name(scope)}`,
  read_pendings: ({ projectId }) => `Read the pending items of the project ${name(projectId)}`,
  read_setup: () => 'Read the setup check',
  read_memory: ({ note }) =>
    note === null ? 'Read the memory index' : `Read the note ${name(note)}`,
  read_project_card: ({ project }) => `Read the card of the project ${name(project)}`,
  read_env_names: ({ project }) => `Read the environment key names of the project ${name(project)}`,
  read_rule_source: ({ source, project }) =>
    source === 'owner_rules'
      ? 'Read the general rules of the person'
      : `Read the Claude memory of the project ${name(project ?? '')}`,
  open_session: ({ project, request }) =>
    `Open a session in the project ${name(project)} asking ${quoted(request)}`,
  read_file: ({ path }) => `Read the file ${name(lastPathPart(path))}`,
  list_folder: ({ path }) => `List the folder ${name(lastPathPart(path))}`,
  search_files: ({ path }) => `Search the files in the folder ${name(lastPathPart(path))}`,
  slack_read: ({ channel }) => `Read Slack in ${name(channel)}`,
  teams_read: ({ chat }) => `Read Teams in ${name(chat)}`,
  open_app: ({ app }) => `Open ${name(app)}`,
  list_windows: () => 'List the windows',
  focus_window: () => 'Bring a window to the front',
  focus_terminal: () => 'Bring the terminal of a session to the front',
  notify: ({ title }) => `Show the notice ${quoted(title)}`,
  ask_you: ({ what }) => `Ask you to do this: ${quoted(what)}`,
  loop_pause: ({ scope }) => `Pause the loop ${name(scope)}`,
  loop_resume: ({ scope }) => `Resume the loop ${name(scope)}`,
  browser_navigate: ({ url }) => `Open a page on ${name(hostOf(url) ?? 'another address')}`,
  browser_read: () => 'Read the open page',
  mute: () => 'Mute',
  stop_speaking: () => 'Stop speaking',
  conversation_open: () => 'Open the conversation in Claude Code',
  conversation_close: () => 'Close the conversation in Claude Code',
  quiet_mode: ({ on }) => (on ? 'Turn quiet mode on' : 'Turn quiet mode off'),
  wake_diagnose: ({ on }) => (on ? 'Turn wake diagnostics on' : 'Turn wake diagnostics off'),
  read_wake_heard: () => 'Read what wake listening heard',
  slack_send: ({ recipients, text }) =>
    `Send on Slack to ${recipients.map(name).join(', ')}: ${quoted(text)}`,
  teams_send: ({ recipients, text }) =>
    `Send on Teams to ${recipients.map(name).join(', ')}: ${quoted(text)}`,
  publish: ({ projectId, target }) => `Publish ${name(target)} in the project ${name(projectId)}`,
  merge: ({ projectId }) => `Merge a change request in the project ${name(projectId)}`,
  log_hours: ({ minutes, note }) => `Log ${String(minutes)} minutes: ${quoted(note)}`,
  memory_write: ({ quote }) => `Save to memory: ${quoted(quote)}`,
  memory_correct: ({ quote }) => `Correct the memory to: ${quoted(quote)}`,
  memory_remove: ({ note }) => `Delete the note ${name(note)} from memory`,
  memory_undo: () => 'Undo the last change to the memory',
  settings_list: () => 'Look at the settings',
  setting_change: ({ key, value }) => settingSpokenIn('en', { key, after: value }),
  setting_undo: () => 'Undo the last setting change',
  loop_set_mode: ({ scope, mode }) => `Switch the loop ${name(scope)} to ${name(mode)}`,
  browser_click: ({ target }) => `Click ${quoted(target)}`,
  browser_type: ({ text }) => `Type ${quoted(text)}`,
  browser_submit: ({ target }) => `Submit the form ${quoted(target)}`,
  agent_request: ({ text }) => `Ask a Claude Code session: ${quoted(text)}`,
  agent_answer: ({ answer }) => `Answer a Claude Code session: ${quoted(answer)}`,
  agent_permission: () => 'Answer a permission request of a Claude Code session',
  deploy: ({ projectId, environment }) =>
    `Deploy the project ${name(projectId)} to ${name(environment)}`,
  delete: ({ target, recoverable }) =>
    recoverable ? `Move ${quoted(target)} to the trash` : `Delete ${quoted(target)} for good`,
};
