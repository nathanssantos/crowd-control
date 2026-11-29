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
      UserPromptSubmit: [entry(HOOK_TIMEOUT_SECONDS, false)],
      PermissionRequest: [entry(STOP_TIMEOUT_SECONDS, true)],
      PostToolBatch: [entry(STOP_TIMEOUT_SECONDS, true)],
      Stop: [entry(STOP_TIMEOUT_SECONDS, true)],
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

export function createHandOver(options: HandOverOptions): HandOverService {
  let handedOver: HandOver | null = null;
  let configFile: string | null = null;
  let hookFiles: string[] = [];
  let terminalSessionId: string | null = null;

  function writeToolsConfig(): string {
    const file = join(
      options.dataDirectory,
      `assistant-tools-${randomBytes(FILE_SUFFIX_BYTES).toString('hex')}.json`,
    );
    const config = {
      mcpServers: {
        [ASSISTANT_SERVER]: {
          type: 'http',
          url: options.toolsUrl,
          headers: { authorization: `${TOKEN_SCHEME} ${options.toolsSecret}` },
        },
      },
    };
    writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`, { mode: OWNER_ONLY_FILE });
    chmodSync(file, OWNER_ONLY_FILE);
    return file;
  }

  function ownerOnlyFile(prefix: string, text: string): string {
    const file = join(
      options.dataDirectory,
      `${prefix}-${randomBytes(FILE_SUFFIX_BYTES).toString('hex')}.${prefix.endsWith('curl') ? 'conf' : 'json'}`,
    );
    writeFileSync(file, text, { mode: OWNER_ONLY_FILE });
    chmodSync(file, OWNER_ONLY_FILE);
    return file;
  }

  function writeHookSettings(hookUrl: string): string {
    const curlFile = ownerOnlyFile(
      'assistant-hook-curl',
      terminalHookCurlConfig(hookUrl, options.toolsSecret),
    );
    const settingsFile = ownerOnlyFile(
      'assistant-hooks',
      `${JSON.stringify(terminalHookSettings(curlFile), null, 2)}\n`,
    );
    hookFiles = [curlFile, settingsFile];
    return settingsFile;
  }

  function removeToolsConfig(): void {
    if (configFile !== null) rmSync(configFile, { force: true });
    configFile = null;
    for (const file of hookFiles) rmSync(file, { force: true });
    hookFiles = [];
  }

  function takeBack(reason: TakeBackReason): boolean {
    if (handedOver === null) return false;
    const { sessionId } = handedOver;
    handedOver = null;
    terminalSessionId = null;
    removeToolsConfig();
    options.record({ type: 'assistant.taken_back', payload: { sessionId, reason } });
    options.resume();
    return true;
  }

  return {
    commandFor: () => {
      const sessionId = options.sessionId();
      if (sessionId === null) return Promise.reject(new Refused(NO_CONVERSATION));
      removeToolsConfig();
      configFile = writeToolsConfig();
      const { name, prompt } = options.persona();
      const configDirectory = options.configDirectory();
      const settingsFile =
        options.hookUrl === undefined ? null : writeHookSettings(options.hookUrl);
      const appended = [options.rules, ownNameLine(name), prompt]
        .filter((part): part is string => part !== undefined && part !== '')
        .join('\n\n');
      const parts = [
        ...(configDirectory === null ? [] : [`CLAUDE_CONFIG_DIR=${shellQuoted(configDirectory)}`]),
        CLAUDE,
        '--resume',
        shellQuoted(sessionId),
        '--name',
        shellQuoted(name),
        '--append-system-prompt',
        shellQuoted(options.rules === undefined ? `${ownNameLine(name)}\n\n${prompt}` : appended),
        '--mcp-config',
        shellQuoted(configFile),
        ...(settingsFile === null ? [] : ['--settings', shellQuoted(settingsFile)]),
        ...sessionFlags(options.sessionOptions?.()),
      ];
      return Promise.resolve({ command: parts.join(' '), directory: options.home() });
    },
    open: async () => {
      if (handedOver !== null) throw new Refused(ALREADY_OPEN);
      const sessionId = options.sessionId();
      if (sessionId === null) throw new Refused(NO_CONVERSATION);
      options.release();
      let opened: OpenedTerminal;
      try {
        opened = await options.openTerminal({ kind: 'assistant_conversation' });
        handedOver = { terminalId: opened.terminalId, sessionId };
      } catch (error) {
        removeToolsConfig();
        options.resume();
        throw error;
      }
      const current = handedOver;
      options.record({ type: 'assistant.handed_over', payload: current });
      return { ...current, opened: await openedInAWindow(options.commands, opened) };
    },
    takeBack,
    watch: (event) => {
      if (handedOver === null) return;
      if (event.type === 'terminal.closed' && event.payload.terminalId === handedOver.terminalId) {
        takeBack('terminal_closed');
        return;
      }
      if (
        event.type === 'terminal.session_seen' &&
        event.payload.session.directory === options.home()
      ) {
        terminalSessionId = event.payload.session.id;
        return;
      }
      if (
        event.type === 'terminal.session_closed' &&
        event.payload.terminalId === terminalSessionId
      ) {
        takeBack('session_ended');
      }
    },
    current: () => handedOver,
  };
}
