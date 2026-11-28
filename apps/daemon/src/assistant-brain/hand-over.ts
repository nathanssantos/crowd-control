import { randomBytes } from 'node:crypto';
import { chmodSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type DomainEvent,
  type EventEnvelope,
  type HandOver,
  type OpenedTerminal,
  type TakeBackReason,
  type TerminalPurpose,
  TOKEN_SCHEME,
} from '@crowd-control/protocol';
import { Refused } from '../errors.ts';
import type { TerminalCommand } from '../terminals.ts';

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
  openTerminal: (purpose: TerminalPurpose) => Promise<OpenedTerminal>;
  release: () => void;
  resume: () => void;
  record: (event: DomainEvent) => void;
}

export interface HandOverService {
  commandFor: () => Promise<TerminalCommand>;
  open: () => Promise<HandOver>;
  takeBack: (reason: TakeBackReason) => boolean;
  watch: (event: EventEnvelope) => void;
  current: () => HandOver | null;
}

export function shellQuoted(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function createHandOver(options: HandOverOptions): HandOverService {
  let handedOver: HandOver | null = null;
  let configFile: string | null = null;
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

  function removeToolsConfig(): void {
    if (configFile !== null) rmSync(configFile, { force: true });
    configFile = null;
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
      const parts = [
        ...(configDirectory === null ? [] : [`CLAUDE_CONFIG_DIR=${shellQuoted(configDirectory)}`]),
        CLAUDE,
        '--resume',
        shellQuoted(sessionId),
        '--name',
        shellQuoted(name),
        '--append-system-prompt',
        shellQuoted(`Seu nome é ${name}.\n\n${prompt}`),
        '--mcp-config',
        shellQuoted(configFile),
      ];
      return Promise.resolve({ command: parts.join(' '), directory: options.home() });
    },
    open: async () => {
      if (handedOver !== null) throw new Refused(ALREADY_OPEN);
      const sessionId = options.sessionId();
      if (sessionId === null) throw new Refused(NO_CONVERSATION);
      options.release();
      try {
        const opened = await options.openTerminal({ kind: 'assistant_conversation' });
        handedOver = { terminalId: opened.terminalId, sessionId };
      } catch (error) {
        removeToolsConfig();
        options.resume();
        throw error;
      }
      options.record({ type: 'assistant.handed_over', payload: handedOver });
      return handedOver;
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
