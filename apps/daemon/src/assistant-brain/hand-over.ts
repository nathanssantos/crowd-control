import { randomBytes } from 'node:crypto';
import { chmodSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type DomainEvent,
  type EventEnvelope,
  type HandOver,
  type OpenedConversation,
  type OpenedTerminal,
  type OpenInClaudeCodeResult,
  type TakeBackReason,
  type TerminalPurpose,
  TOKEN_SCHEME,
} from '@crowd-control/protocol';
import { Refused } from '../errors.ts';
import type { TerminalCommand } from '../terminals.ts';
import type { CommandChannel } from './command-channel.ts';
import { ownNameLine } from './terminal-prompts.ts';

const OWNER_ONLY_FILE = 0o600;
const FILE_SUFFIX_BYTES = 8;
const CLAUDE = 'claude';
const ASSISTANT_SERVER = 'assistant';
const NO_CONVERSATION = 'The assistant has no conversation to open yet. Talk to it first.';
const ALREADY_OPEN = 'The assistant conversation is already open in Claude Code.';

export interface HandOverOptions {
  home: () => string;
  dataDirectory: string;
  sessionId: () => string | null;
  configDirectory: () => string | null;
  persona: () => { name: string; prompt: string };
  toolsUrl: string;
  toolsSecret: string;
  hookUrl?: string;
  rules?: string;
  sessionOptions?: () => { model: string; effort: string | null };
  openTerminal: (purpose: TerminalPurpose) => Promise<OpenedTerminal>;
  commands?: CommandChannel;
  release: () => void;
  resume: () => void;
  record: (event: DomainEvent) => void;
}

export interface HandOverService {
  commandFor: () => Promise<TerminalCommand>;
  open: () => Promise<OpenInClaudeCodeResult>;
  takeBack: (reason: TakeBackReason) => boolean;
  watch: (event: EventEnvelope) => void;
  current: () => HandOver | null;
}

const HOOK_TIMEOUT_SECONDS = 20;
const STOP_TIMEOUT_SECONDS = 5;
const END_TIMEOUT_SECONDS = 2;
const HOOK_MAX_SECONDS = 18;

export function terminalHookCurlConfig(url: string, secret: string): string {
  return [
    `url = "${url}"`,
    'request = "POST"',
    'header = "content-type: application/json"',
    `header = "authorization: ${TOKEN_SCHEME} ${secret}"`,
    'noproxy = "*"',
    'connect-timeout = 1',
    `max-time = ${String(HOOK_MAX_SECONDS)}`,
    'silent',
    '',
  ].join('\n');
}

export function terminalHookSettings(curlFile: string): { hooks: Record<string, unknown[]> } {
  const command = `curl -q --config ${shellQuoted(curlFile)} --data-binary @- 2>/dev/null; true`;
  const entry = (timeout: number, background: boolean) => ({
    hooks: [{ type: 'command', command, timeout, ...(background ? { async: true } : {}) }],
  });
  return {
    hooks: {
      SessionStart: [entry(STOP_TIMEOUT_SECONDS, false)],
      UserPromptSubmit: [entry(HOOK_TIMEOUT_SECONDS, false)],
      PermissionRequest: [entry(STOP_TIMEOUT_SECONDS, true)],
      PostToolBatch: [entry(STOP_TIMEOUT_SECONDS, true)],
      Stop: [entry(STOP_TIMEOUT_SECONDS, true)],
      StopFailure: [entry(STOP_TIMEOUT_SECONDS, true)],
      SessionEnd: [entry(END_TIMEOUT_SECONDS, false)],
    },
  };
}

export function sessionFlags(
  session: { model: string; effort: string | null } | undefined,
): string[] {
  if (session === undefined) return [];
  return [
    '--model',
    shellQuoted(session.model),
    ...(session.effort === null ? [] : ['--effort', shellQuoted(session.effort)]),
  ];
}

export async function openedInAWindow(
  commands: CommandChannel | undefined,
  opened: OpenedTerminal,
): Promise<OpenedConversation> {
  const result =
    commands === undefined
      ? { outcome: 'expired' as const }
      : await commands.run({
          kind: 'open_terminal',
          terminalId: opened.terminalId,
          directory: opened.directory,
        });
  return {
    terminalId: opened.terminalId,
    inVsCode: result.outcome === 'done',
    command: opened.command,
  };
}

export function shellQuoted(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function randomSuffix(): string {
  return randomBytes(FILE_SUFFIX_BYTES).toString('hex');
}

function writeOwnerOnly(file: string, text: string): string {
  writeFileSync(file, text, { mode: OWNER_ONLY_FILE });
  chmodSync(file, OWNER_ONLY_FILE);
  return file;
}

function writeToolsConfig(options: HandOverOptions): string {
  const config = {
    mcpServers: {
      [ASSISTANT_SERVER]: {
        type: 'http',
        url: options.toolsUrl,
        headers: { authorization: `${TOKEN_SCHEME} ${options.toolsSecret}` },
      },
    },
  };
  return writeOwnerOnly(
    join(options.dataDirectory, `assistant-tools-${randomSuffix()}.json`),
    `${JSON.stringify(config, null, 2)}\n`,
  );
}

function writeHookFiles(
  options: HandOverOptions,
  hookUrl: string,
): { curlFile: string; settingsFile: string } {
  const curlFile = writeOwnerOnly(
    join(options.dataDirectory, `assistant-hook-curl-${randomSuffix()}.conf`),
    terminalHookCurlConfig(hookUrl, options.toolsSecret),
  );
  const settingsFile = writeOwnerOnly(
    join(options.dataDirectory, `assistant-hooks-${randomSuffix()}.json`),
    `${JSON.stringify(terminalHookSettings(curlFile), null, 2)}\n`,
  );
  return { curlFile, settingsFile };
}

interface CommandFiles {
  sessionId: string;
  configFile: string;
  settingsFile: string | null;
}

function appendedPrompt(options: HandOverOptions, persona: { name: string; prompt: string }) {
  if (options.rules === undefined) return `${ownNameLine(persona.name)}\n\n${persona.prompt}`;
  return [options.rules, ownNameLine(persona.name), persona.prompt]
    .filter((part) => part !== '')
    .join('\n\n');
}

function assistantCommand(options: HandOverOptions, files: CommandFiles): string {
  const persona = options.persona();
  const configDirectory = options.configDirectory();
  return [
    ...(configDirectory === null ? [] : [`CLAUDE_CONFIG_DIR=${shellQuoted(configDirectory)}`]),
    CLAUDE,
    '--resume',
    shellQuoted(files.sessionId),
    '--name',
    shellQuoted(persona.name),
    '--append-system-prompt',
    shellQuoted(appendedPrompt(options, persona)),
    '--mcp-config',
    shellQuoted(files.configFile),
    ...(files.settingsFile === null ? [] : ['--settings', shellQuoted(files.settingsFile)]),
    ...sessionFlags(options.sessionOptions?.()),
  ].join(' ');
}

interface HandOverState {
  handedOver: HandOver | null;
  configFile: string | null;
  hookFiles: string[];
  terminalSessionId: string | null;
}

function removeToolsConfig(state: HandOverState): void {
  if (state.configFile !== null) rmSync(state.configFile, { force: true });
  state.configFile = null;
  for (const file of state.hookFiles) rmSync(file, { force: true });
  state.hookFiles = [];
}

function commandFor(options: HandOverOptions, state: HandOverState): Promise<TerminalCommand> {
  const sessionId = options.sessionId();
  if (sessionId === null) return Promise.reject(new Refused(NO_CONVERSATION));
  removeToolsConfig(state);
  const configFile = writeToolsConfig(options);
  state.configFile = configFile;
  const hooks = options.hookUrl === undefined ? null : writeHookFiles(options, options.hookUrl);
  state.hookFiles = hooks === null ? [] : [hooks.curlFile, hooks.settingsFile];
  const settingsFile = hooks?.settingsFile ?? null;
  const command = assistantCommand(options, { sessionId, configFile, settingsFile });
  return Promise.resolve({ command, directory: options.home() });
}

async function openConversation(
  options: HandOverOptions,
  state: HandOverState,
): Promise<OpenInClaudeCodeResult> {
  if (state.handedOver !== null) throw new Refused(ALREADY_OPEN);
  const sessionId = options.sessionId();
  if (sessionId === null) throw new Refused(NO_CONVERSATION);
  options.release();
  let opened: OpenedTerminal;
  let current: HandOver;
  try {
    opened = await options.openTerminal({ kind: 'assistant_conversation' });
    current = { terminalId: opened.terminalId, sessionId };
    state.handedOver = current;
  } catch (error) {
    removeToolsConfig(state);
    options.resume();
    throw error;
  }
  options.record({ type: 'assistant.handed_over', payload: current });
  return { ...current, opened: await openedInAWindow(options.commands, opened) };
}

function watchTerminal(
  {
    options,
    state,
    takeBack,
  }: { options: HandOverOptions; state: HandOverState; takeBack: HandOverService['takeBack'] },
  event: EventEnvelope,
): void {
  if (state.handedOver === null) return;
  if (
    event.type === 'terminal.closed' &&
    event.payload.terminalId === state.handedOver.terminalId
  ) {
    takeBack('terminal_closed');
    return;
  }
  if (
    event.type === 'terminal.session_seen' &&
    event.payload.session.directory === options.home()
  ) {
    state.terminalSessionId = event.payload.session.id;
    return;
  }
  if (
    event.type === 'terminal.session_closed' &&
    event.payload.terminalId === state.terminalSessionId
  ) {
    takeBack('session_ended');
  }
}

export function createHandOver(options: HandOverOptions): HandOverService {
  const state: HandOverState = {
    handedOver: null,
    configFile: null,
    hookFiles: [],
    terminalSessionId: null,
  };

  function takeBack(reason: TakeBackReason): boolean {
    if (state.handedOver === null) return false;
    const { sessionId } = state.handedOver;
    state.handedOver = null;
    state.terminalSessionId = null;
    removeToolsConfig(state);
    options.record({ type: 'assistant.taken_back', payload: { sessionId, reason } });
    options.resume();
    return true;
  }

  return {
    commandFor: () => commandFor(options, state),
    open: () => openConversation(options, state),
    takeBack,
    watch: (event) => {
      watchTerminal({ options, state, takeBack }, event);
    },
    current: () => state.handedOver,
  };
}
