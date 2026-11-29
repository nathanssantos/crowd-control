import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { BrainEvent } from '@crowd-control/assistant-runtime';
import type {
  DomainEvent,
  EventEnvelope,
  OpenedConversation,
  OpenedTerminal,
  ProjectConversation,
  ProjectConversations,
  ProjectSession,
  TerminalPurpose,
  TerminalSession,
} from '@crowd-control/protocol';
import { PROJECT_CONVERSATION_ENDS } from '@crowd-control/protocol';
import { Refused } from '../errors.ts';
import type { TerminalCommand } from '../terminals.ts';
import type { CommandChannel } from './command-channel.ts';
import {
  openedInAWindow,
  sessionFlags,
  shellQuoted,
  terminalHookCurlConfig,
  terminalHookSettings,
} from './hand-over.ts';
import type { HookTarget } from './terminal-hook.ts';
import type { TerminalBrain, TerminalSeen, TypingTarget } from './terminal-brain.ts';

export const VOICE_RULE = [
  'The person may be talking to you by voice through Crowd Control, and hears your answer read aloud.',
  'Begin every answer with one or two short sentences that can be said aloud, in the language of the question.',
  'Put the detail after them; it stays on the screen.',
].join(' ');
export const NOT_IN_VSCODE =
  'Essa conversa está num terminal fora do VS Code. Para falar com ela, reabra a conversa aqui.';
export const SESSIONS_LISTED = 12;

const OWNER_ONLY_FILE = 0o600;
const TOKEN_BYTES = 16;
const CLAUDE = 'claude';
const NO_OPENING = 'No project conversation is waiting to open in this folder.';

type End = (typeof PROJECT_CONVERSATION_ENDS)[number];

export interface ProjectConversationsOptions {
  dataDirectory: string;
  hookUrl: string;
  hookSecret: string;
  configDirectoryOf: (folder: string) => string | null;
  sessionOptions: () => { model: string; effort: string | null };
  openTerminal: (purpose: TerminalPurpose) => Promise<OpenedTerminal>;
  commands?: CommandChannel;
  record: (event: DomainEvent) => void;
  sessions: () => TerminalSession[];
  history: (folder: string) => ProjectSession[];
  brainFor: (parts: {
    target: () => TypingTarget | null;
    seen: (seen: TerminalSeen) => void;
  }) => TerminalBrain;
  seen?: (folder: string, seen: TerminalSeen) => void;
  newToken?: () => string;
}

export interface AttachedProject {
  conversation: ProjectConversation;
  brain: TerminalBrain;
}

export interface ProjectConversationsService {
  list: (folder: string) => ProjectConversations;
  attach: (
    folder: string,
    sessionId: string | null,
  ) => Promise<{ attached: ProjectConversation; opened: OpenedConversation | null }>;
  detach: (folder: string, reason: End) => boolean;
  commandFor: (
    purpose: Extract<TerminalPurpose, { kind: 'project_conversation' }>,
  ) => TerminalCommand;
  current: (folder: string) => AttachedProject | null;
  hookTarget: (token: string) => HookTarget | null;
  observed: (raw: unknown) => void;
  watch: (event: EventEnvelope) => void;
  restart: (folder: string) => Promise<boolean>;
  listen: (listener: (event: BrainEvent) => void) => () => void;
}

interface Held extends AttachedProject {
  token: string | null;
  files: string[];
}

interface Observed {
  hook_event_name?: unknown;
  session_id?: unknown;
  transcript_path?: unknown;
  prompt?: unknown;
  permission_mode?: unknown;
  effort?: unknown;
}

export function sameFolder(left: string, right: string): boolean {
  const real = (path: string) => (existsSync(path) ? realpathSync(path) : resolve(path));
  return real(left) === real(right);
}

const textOf = (value: unknown): string | null => (typeof value === 'string' ? value : null);

export function createProjectConversations(
  options: ProjectConversationsOptions,
): ProjectConversationsService {
  const held = new Map<string, Held>();
  const listeners = new Set<(event: BrainEvent) => void>();
  const opening = new Map<string, string>();
  const newToken = options.newToken ?? (() => randomBytes(TOKEN_BYTES).toString('hex'));

  const keyOf = (folder: string): string => {
    const found = [...held.keys(), ...opening.keys()].find((key) => sameFolder(key, folder));
    return found ?? folder;
  };

  const ownerOnlyFile = (name: string, text: string): string => {
    const file = join(options.dataDirectory, name);
    writeFileSync(file, text, { mode: OWNER_ONLY_FILE });
    chmodSync(file, OWNER_ONLY_FILE);
    return file;
  };

  const running = (folder: string): TerminalSession[] =>
    options.sessions().filter((session) => sameFolder(session.directory, folder));

  const list = (folder: string): ProjectConversations => {
    const live: ProjectSession[] = running(folder).map((session) => ({
      sessionId: session.id,
      title: session.title,
      lastActivityAt: session.lastActivityAt,
      place: session.termProgram === 'vscode' ? 'vscode' : 'elsewhere',
    }));
    const past = options
      .history(folder)
      .filter((session) => !live.some((each) => each.sessionId === session.sessionId));
    return {
      folder,
      attached: held.get(keyOf(folder))?.conversation ?? null,
      sessions: [...live, ...past].slice(0, SESSIONS_LISTED),
    };
  };

  const record = (conversation: ProjectConversation) => {
    options.record({ type: 'assistant.project_conversation_attached', payload: conversation });
  };

  const detach = (folder: string, reason: End): boolean => {
    const key = keyOf(folder);
    const found = held.get(key);
    if (!found) return false;
    held.delete(key);
    for (const file of found.files) rmSync(file, { force: true });
    found.brain.closed();
    options.record({
      type: 'assistant.project_conversation_detached',
      payload: { folder: found.conversation.folder, reason },
    });
    return true;
  };

  const hold = (
    folder: string,
    conversation: ProjectConversation,
    token: string | null,
    files: string[],
  ) => {
    let current = conversation;
    const target = (): TypingTarget | null => {
      if (current.origin === 'opened') {
        return current.terminalId === null
          ? null
          : { kind: 'terminal', terminalId: current.terminalId };
      }
      if (!current.canType || current.sessionId === null) {
        return { kind: 'unreachable', message: NOT_IN_VSCODE };
      }
      return { kind: 'session', sessionId: current.sessionId };
    };
    const brain = options.brainFor({
      target,
      seen: (seen) => options.seen?.(current.folder, seen),
    });
    brain.listen((event) => {
      for (const listener of listeners) listener(event);
    });
    const entry: Held = {
      get conversation() {
        return current;
      },
      set conversation(next: ProjectConversation) {
        current = next;
      },
      brain,
      token,
      files,
    };
    held.set(folder, entry);
    record(current);
    return entry;
  };

  const titleOf = (folder: string, sessionId: string | null): string | null =>
    sessionId === null
      ? null
      : (list(folder).sessions.find((session) => session.sessionId === sessionId)?.title ?? null);

  const attach = async (folder: string, sessionId: string | null) => {
    detach(folder, 'replaced');
    const live =
      sessionId === null ? undefined : running(folder).find((each) => each.id === sessionId);
    if (live !== undefined && sessionId !== null) {
      const attached = hold(
        folder,
        {
          folder,
          sessionId,
          terminalId: null,
          origin: 'running',
          title: live.title,
          canType: live.termProgram === 'vscode',
        },
        null,
        [],
      ).conversation;
      return { attached, opened: null };
    }
    const token = newToken();
    opening.set(folder, token);
    let opened: OpenedTerminal;
    try {
      opened = await options.openTerminal({ kind: 'project_conversation', folder, sessionId });
    } finally {
      opening.delete(folder);
    }
    const files = [
      join(options.dataDirectory, `project-hook-curl-${token}.conf`),
      join(options.dataDirectory, `project-hooks-${token}.json`),
    ];
    const attached = hold(
      folder,
      {
        folder,
        sessionId,
        terminalId: opened.terminalId,
        origin: 'opened',
        title: titleOf(folder, sessionId),
        canType: true,
      },
      token,
      files,
    ).conversation;
    return { attached, opened: await openedInAWindow(options.commands, opened) };
  };

  const byToken = (token: string): [string, Held] | null =>
    [...held].find(([, entry]) => entry.token === token) ?? null;

  return {
    list,
    attach,
    detach,
    commandFor: (purpose) => {
      const token = opening.get(purpose.folder);
      if (token === undefined) throw new Refused(NO_OPENING);
      const curlFile = ownerOnlyFile(
        `project-hook-curl-${token}.conf`,
        terminalHookCurlConfig(`${options.hookUrl}/${token}`, options.hookSecret),
      );
      const settingsFile = ownerOnlyFile(
        `project-hooks-${token}.json`,
        `${JSON.stringify(terminalHookSettings(curlFile), null, 2)}\n`,
      );
      const configDirectory = options.configDirectoryOf(purpose.folder);
      const parts = [
        ...(configDirectory === null ? [] : [`CLAUDE_CONFIG_DIR=${shellQuoted(configDirectory)}`]),
        CLAUDE,
        ...(purpose.sessionId === null ? [] : ['--resume', shellQuoted(purpose.sessionId)]),
        '--settings',
        shellQuoted(settingsFile),
        '--append-system-prompt',
        shellQuoted(VOICE_RULE),
        ...sessionFlags(options.sessionOptions()),
      ];
      return { command: parts.join(' '), directory: purpose.folder };
    },
    current: (folder) => held.get(keyOf(folder)) ?? null,
    hookTarget: (token) => {
      const found = byToken(token);
      if (found === null) return null;
      const [key, entry] = found;
      return {
        brain: entry.brain,
        ended: () => {
          detach(key, 'session_ended');
        },
        sessionSeen: (sessionId) => {
          if (entry.conversation.sessionId === sessionId) return;
          entry.conversation = {
            ...entry.conversation,
            sessionId,
            title: entry.conversation.title ?? titleOf(key, sessionId),
          };
          record(entry.conversation);
        },
      };
    },
    observed: (raw) => {
      const hook = (raw ?? {}) as Observed;
      const sessionId = textOf(hook.session_id);
      if (sessionId === null) return;
      const found = [...held].find(
        ([, entry]) =>
          entry.conversation.origin === 'running' && entry.conversation.sessionId === sessionId,
      );
      if (!found) return;
      const [key, entry] = found;
      const transcriptPath = textOf(hook.transcript_path);
      const reported = {
        permissionMode: textOf(hook.permission_mode),
        effort: textOf(hook.effort),
      };
      switch (hook.hook_event_name) {
        case 'UserPromptSubmit':
          void entry.brain.prompted({
            prompt: textOf(hook.prompt) ?? '',
            transcriptPath,
            ...reported,
          });
          return;
        case 'Stop':
          entry.brain.stopped({ transcriptPath, ...reported });
          return;
        case 'SessionEnd':
          detach(key, 'session_ended');
          return;
        default:
      }
    },
    watch: (event) => {
      if (event.type === 'terminal.closed') {
        const found = [...held].find(
          ([, entry]) => entry.conversation.terminalId === event.payload.terminalId,
        );
        if (found) detach(found[0], 'terminal_closed');
        return;
      }
      if (event.type === 'terminal.session_closed') {
        const found = [...held].find(
          ([, entry]) =>
            entry.conversation.origin === 'running' &&
            entry.conversation.sessionId === event.payload.terminalId,
        );
        if (found) detach(found[0], 'session_ended');
      }
    },
    restart: async (folder) => {
      const entry = held.get(keyOf(folder));
      if (entry?.conversation.origin !== 'opened' || entry.conversation.sessionId === null)
        return false;
      await attach(entry.conversation.folder, entry.conversation.sessionId);
      return true;
    },
    listen: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
