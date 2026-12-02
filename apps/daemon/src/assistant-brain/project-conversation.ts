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
import {
  PROJECT_CONVERSATION_ENDS,
  type WaitEnd,
  type WaitKind,
  waitKindOf,
} from '@crowd-control/protocol';
import { Refused } from '../errors.ts';
import type { ClaudePresence } from '../observation/claude-presence.ts';
import { type PermissionAnswer, readPermissionAnswer } from '../observation/permission-answer.ts';
import { createHookWaits, type HookWaits } from './hook-waits.ts';
import type { TerminalCommand } from '../terminals.ts';
import type { CommandChannel } from './command-channel.ts';
import { createLastUsedSessions, type LastUsedSessions } from './last-used-sessions.ts';
import {
  openedInAWindow,
  sessionFlags,
  shellQuoted,
  terminalHookCurlConfig,
  terminalHookSettings,
} from './hand-over.ts';
import {
  createGuidanceNotes,
  type GuidanceNotes,
  type GuidedSession,
  promptOutput,
  type SessionGuidance,
  sessionStartOutput,
} from './session-guidance.ts';
import type { HookTarget } from './terminal-hook.ts';
import {
  scheduledPromptsOf,
  type TerminalBrain,
  type TerminalPrompt,
  type TerminalSeen,
  type TerminalStop,
  type TypingTarget,
} from './terminal-brain.ts';
import { PROJECT_VOICE_RULE } from './terminal-prompts.ts';
import { modelAlias } from './terminal-settings.ts';
import { watchTranscriptOptions } from './transcript-options.ts';

export const NOT_IN_VSCODE =
  'Essa conversa está num terminal fora do VS Code. Para falar com ela, reabra a conversa aqui.';
export const STILL_OPEN_ELSEWHERE =
  'Essa conversa ainda está aberta em outro terminal. Feche lá primeiro e peça de novo para reabrir aqui.';
export const SESSIONS_LISTED = 12;

const OWNER_ONLY_FILE = 0o600;
const TOKEN_BYTES = 16;
const CLAUDE = 'claude';
const NO_OPENING = 'No project conversation is waiting to open in this folder.';
const TURN_ID_PREFIX = 'project';

type End = (typeof PROJECT_CONVERSATION_ENDS)[number];

export interface ProjectConversationsOptions {
  dataDirectory: string;
  hookUrl: string;
  hookSecret: string;
  configDirectoryOf: (folder: string) => string | null;
  sessionOptions: (folder: string) => { model: string; effort: string | null };
  openTerminal: (purpose: TerminalPurpose) => Promise<OpenedTerminal>;
  commands?: CommandChannel;
  record: (event: DomainEvent) => void;
  sessions: () => TerminalSession[];
  isAlive?: (pid: number) => boolean;
  history: (folder: string) => ProjectSession[];
  sessionGuidance?: SessionGuidance;
  brainFor: (parts: {
    target: () => TypingTarget | null;
    seen: (seen: TerminalSeen) => void;
    turnIdPrefix: string;
    presence: () => ClaudePresence | null;
  }) => TerminalBrain;
  answerOf?: (
    transcriptPath: string,
    wait: { since: string; toolName: string | null },
  ) => PermissionAnswer | null;
  presenceOf?: (place: {
    configDirectory: string | null;
    pid: number;
    sessionId: string;
  }) => ClaudePresence | null;
  seen?: (folder: string, seen: TerminalSeen) => void;
  folderShown?: (folder: string, conversation: ProjectConversation | null) => void;
  transcriptOf?: (session: { folder: string; sessionId: string }) => string;
  every?: (delayMs: number, task: () => void) => () => void;
  newToken?: () => string;
  now?: () => Date;
}

export interface AttachedProject {
  conversation: ProjectConversation;
  brain: TerminalBrain;
  optionsSeen: (seen: TerminalSeen) => void;
}

export type AttachOutcome =
  | { attached: ProjectConversation; opened: OpenedConversation | null }
  | { refused: 'open_elsewhere'; message: string };

export interface AttachChoice {
  sessionId: string | null;
  reopen?: boolean;
}

export interface ProjectConversationsService {
  list: (folder: string) => ProjectConversations;
  attach: (folder: string, choice: AttachChoice) => Promise<AttachOutcome>;
  detach: (folder: string, reason: End) => boolean;
  follow: (folder: string) => void;
  followSession: (focused: FocusedSession) => void;
  followBehind: (folder: string) => void;
  commandFor: (
    purpose: Extract<TerminalPurpose, { kind: 'project_conversation' }>,
  ) => TerminalCommand;
  current: (folder: string) => AttachedProject | null;
  hookTarget: (token: string) => HookTarget | null;
  observed: (raw: unknown) => void;
  answerObserved: (raw: unknown, place: ObservedPlace) => object | null;
  watch: (event: EventEnvelope) => void;
  listen: (listener: FolderListener) => () => void;
  interrupt: (turnId: string) => void;
}

export type FolderListener = (event: BrainEvent, folder: string) => void;

export interface FocusedSession {
  folder: string;
  sessionId: string;
}

interface Held extends AttachedProject {
  token: string | null;
  files: string[];
  stopWatching: () => void;
  hookWaits: HookWaits;
}

export interface ObservedPlace {
  termProgram: string | null;
}

interface Observed {
  hook_event_name?: unknown;
  session_id?: unknown;
  cwd?: unknown;
  agent_id?: unknown;
  source?: unknown;
  last_assistant_message?: unknown;
  background_tasks?: unknown;
  session_crons?: unknown;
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

function effortOf(value: unknown): string | null {
  if (typeof value === 'object' && value !== null)
    return textOf((value as { level?: unknown }).level);
  return textOf(value);
}

interface Conversations {
  options: ProjectConversationsOptions;
  held: Map<string, Held>;
  opening: Map<string, string>;
  listeners: Set<FolderListener>;
  chosenAt: Map<string, number>;
  endedAt: Map<string, number>;
  lastUsed: LastUsedSessions;
  front: string | null;
  brainsMade: number;
  now: () => number;
  keyOf: (folder: string) => string;
  list: (folder: string) => ProjectConversations;
  detach: (folder: string, reason: End) => boolean;
  record: (conversation: ProjectConversation) => void;
  titleOf: (folder: string, sessionId: string | null) => string | null;
}

interface Holding {
  folder: string;
  conversation: ProjectConversation;
  token: string | null;
  files: string[];
}

function liveSessionsIn(options: ProjectConversationsOptions, folder: string): ProjectSession[] {
  return options
    .sessions()
    .filter((session) => sameFolder(session.directory, folder))
    .map((session) => ({
      sessionId: session.id,
      title: session.title,
      lastActivityAt: session.lastActivityAt,
      place: session.termProgram === 'vscode' ? 'vscode' : 'elsewhere',
    }));
}

function sessionsOf(options: ProjectConversationsOptions, folder: string): ProjectSession[] {
  const live = liveSessionsIn(options, folder);
  const past = options
    .history(folder)
    .filter((session) => !live.some((each) => each.sessionId === session.sessionId));
  return [...live, ...past].slice(0, SESSIONS_LISTED);
}

function removeHeld(core: Conversations, { key, reason }: { key: string; reason: End }): boolean {
  const found = core.held.get(key);
  if (!found) return false;
  core.held.delete(key);
  if (reason === 'session_ended' && found.conversation.sessionId !== null) {
    core.endedAt.set(found.conversation.sessionId, core.now());
  }
  for (const file of found.files) rmSync(file, { force: true });
  found.stopWatching();
  found.brain.closed();
  core.options.record({
    type: 'assistant.project_conversation_detached',
    payload: { folder: found.conversation.folder, reason },
  });
  return true;
}

function createConversations(options: ProjectConversationsOptions): Conversations {
  const held = new Map<string, Held>();
  const opening = new Map<string, string>();
  const keyOf = (folder: string): string =>
    [...held.keys(), ...opening.keys()].find((key) => sameFolder(key, folder)) ?? folder;
  const list = (folder: string): ProjectConversations => ({
    folder,
    attached: held.get(keyOf(folder))?.conversation ?? null,
    sessions: sessionsOf(options, folder),
  });
  const core: Conversations = {
    options,
    held,
    opening,
    listeners: new Set(),
    chosenAt: new Map(),
    endedAt: new Map(),
    lastUsed: createLastUsedSessions({ dataDirectory: options.dataDirectory, sameFolder }),
    front: null,
    brainsMade: 0,
    now: () => (options.now ?? (() => new Date()))().getTime(),
    keyOf,
    list,
    detach: (folder, reason) => removeHeld(core, { key: keyOf(folder), reason }),
    record: (conversation) => {
      options.record({ type: 'assistant.project_conversation_attached', payload: conversation });
    },
    titleOf: (folder, sessionId) =>
      sessionId === null
        ? null
        : (list(folder).sessions.find((session) => session.sessionId === sessionId)?.title ?? null),
  };
  return core;
}

function typingTargetOf(conversation: ProjectConversation): TypingTarget | null {
  if (conversation.origin === 'opened') {
    return conversation.terminalId === null
      ? null
      : { kind: 'terminal', terminalId: conversation.terminalId };
  }
  if (!conversation.canType || conversation.sessionId === null) {
    return { kind: 'unreachable', message: NOT_IN_VSCODE };
  }
  return { kind: 'session', sessionId: conversation.sessionId };
}

function rememberUse(
  core: Conversations,
  { folder, sessionId }: { folder: string; sessionId: string | null },
): void {
  if (sessionId === null) return;
  core.lastUsed.remember({ folder, sessionId, usedAt: new Date(core.now()).toISOString() });
}

function rememberedWhenSpokenTo(
  core: Conversations,
  { brain, conversation }: { brain: TerminalBrain; conversation: () => ProjectConversation },
): TerminalBrain {
  return {
    ...brain,
    send: (turn) => {
      rememberUse(core, conversation());
      brain.send(turn);
    },
  };
}

function passOnFromItsFolder(
  core: Conversations,
  { event, folder }: { event: BrainEvent; folder: string },
): void {
  for (const listener of [...core.listeners]) listener(event, folder);
}

function bringToFront(core: Conversations, folder: string): void {
  const moved = core.front === null || !sameFolder(core.front, folder);
  core.front = folder;
  followTheFolder(core, folder);
  if (!moved) return;
  showTheFolder(core, folder);
}

function showTheFolder(core: Conversations, folder: string): void {
  core.options.folderShown?.(folder, core.held.get(core.keyOf(folder))?.conversation ?? null);
}

function followBehind(core: Conversations, folder: string): void {
  followTheFolder(core, folder);
  showTheFolder(core, folder);
}

function watchTheTranscript(
  options: ProjectConversationsOptions,
  {
    conversation,
    seen,
  }: { conversation: () => ProjectConversation; seen: (seen: TerminalSeen) => void },
): () => void {
  const { transcriptOf } = options;
  if (transcriptOf === undefined) return () => undefined;
  return watchTranscriptOptions({
    path: () => {
      const { folder, sessionId } = conversation();
      return sessionId === null ? null : transcriptOf({ folder, sessionId });
    },
    seen,
    ...(options.every === undefined ? {} : { every: options.every }),
  });
}

function hold(core: Conversations, holding: Holding): Held {
  const { options } = core;
  let current = holding.conversation;
  const optionsSeen = (seen: TerminalSeen) => {
    options.seen?.(current.folder, seen);
    const model = seen.model === undefined ? (current.model ?? null) : modelAlias(seen.model);
    const effort = seen.effort ?? current.effort ?? null;
    if (model === (current.model ?? null) && effort === (current.effort ?? null)) return;
    current = { ...current, model, effort };
    core.record(current);
  };
  core.brainsMade += 1;
  const followed = options.brainFor({
    target: () => typingTargetOf(current),
    seen: optionsSeen,
    turnIdPrefix: `${TURN_ID_PREFIX}-${String(core.brainsMade)}`,
    presence: () => presenceOfConversation(options, current),
  });
  followed.listen((event) => {
    passOnFromItsFolder(core, { event, folder: current.folder });
  });
  const brain = rememberedWhenSpokenTo(core, { brain: followed, conversation: () => current });
  const entry: Held = {
    get conversation() {
      return current;
    },
    set conversation(next: ProjectConversation) {
      current = next;
    },
    brain,
    optionsSeen,
    token: holding.token,
    files: holding.files,
    stopWatching: () => undefined,
    hookWaits: createHookWaits({
      now: options.now ?? (() => new Date()),
      answerOf: options.answerOf ?? readPermissionAnswer,
    }),
  };
  core.held.set(holding.folder, entry);
  core.record(current);
  entry.stopWatching = watchTheTranscript(options, {
    conversation: () => current,
    seen: optionsSeen,
  });
  return entry;
}

function presenceOfConversation(
  options: ProjectConversationsOptions,
  { sessionId }: ProjectConversation,
): ClaudePresence | null {
  if (sessionId === null || options.presenceOf === undefined) return null;
  const session = options.sessions().find((each) => each.id === sessionId);
  const pid = session?.pid;
  if (pid === null || pid === undefined) return null;
  return options.presenceOf({ configDirectory: session?.configDirectory ?? null, pid, sessionId });
}

function runsNow(options: ProjectConversationsOptions, session: TerminalSession): boolean {
  const isAlive = options.isAlive ?? (() => true);
  return session.pid === null || session.pid === undefined || isAlive(session.pid);
}

function liveSession(
  options: ProjectConversationsOptions,
  sessionId: string,
): TerminalSession | undefined {
  return options.sessions().find((each) => each.id === sessionId && runsNow(options, each));
}

async function openInNewTerminal(
  { core, newToken }: { core: Conversations; newToken: () => string },
  { folder, sessionId }: { folder: string; sessionId: string | null },
): Promise<AttachOutcome> {
  const { options } = core;
  const token = newToken();
  core.opening.set(folder, token);
  let opened: OpenedTerminal;
  try {
    opened = await options.openTerminal({ kind: 'project_conversation', folder, sessionId });
  } finally {
    core.opening.delete(folder);
  }
  const files = [
    join(options.dataDirectory, `project-hook-curl-${token}.conf`),
    join(options.dataDirectory, `project-hooks-${token}.json`),
  ];
  const conversation: ProjectConversation = {
    folder,
    sessionId,
    terminalId: opened.terminalId,
    origin: 'opened',
    title: core.titleOf(folder, sessionId),
    canType: true,
    optionsControl: 'restart',
  };
  const attached = hold(core, { folder, conversation, token, files }).conversation;
  return { attached, opened: await openedInAWindow(options.commands, opened) };
}

function attachRunning(
  core: Conversations,
  { folder, sessionId, live }: { folder: string; sessionId: string; live: TerminalSession },
): AttachOutcome {
  const conversation: ProjectConversation = {
    folder,
    sessionId,
    terminalId: null,
    origin: 'running',
    title: live.title,
    canType: live.termProgram === 'vscode',
    optionsControl: live.termProgram === 'vscode' ? 'typed' : 'read_only',
  };
  return {
    attached: hold(core, { folder, conversation, token: null, files: [] }).conversation,
    opened: null,
  };
}

function stillTheSame(
  here: ProjectConversation,
  { live, reopen }: { live: TerminalSession | undefined; reopen: boolean },
): boolean {
  if (here.origin === 'opened') return true;
  if (live === undefined) return false;
  const inVsCode = live.termProgram === 'vscode';
  return inVsCode === here.canType && (inVsCode || !reopen);
}

function createAttach(
  core: Conversations,
  newToken: () => string,
): ProjectConversationsService['attach'] {
  return async (folder, { sessionId, reopen = false }) => {
    const here = core.held.get(core.keyOf(folder))?.conversation;
    const live = sessionId === null ? undefined : liveSession(core.options, sessionId);
    if (
      sessionId !== null &&
      here?.sessionId === sessionId &&
      stillTheSame(here, { live, reopen })
    ) {
      markChosen(core, folder);
      rememberUse(core, { folder, sessionId });
      return { attached: here, opened: null };
    }
    if (live !== undefined && reopen && live.termProgram !== 'vscode') {
      return { refused: 'open_elsewhere', message: STILL_OPEN_ELSEWHERE };
    }
    core.detach(folder, 'replaced');
    markChosen(core, folder);
    rememberUse(core, { folder, sessionId });
    if (live !== undefined && sessionId !== null) {
      return attachRunning(core, { folder, sessionId, live });
    }
    return openInNewTerminal({ core, newToken }, { folder, sessionId });
  };
}

function chosenEntry(core: Conversations, folder: string): [string, number] | undefined {
  return [...core.chosenAt].find(([key]) => sameFolder(key, folder));
}

function markChosen(core: Conversations, folder: string): void {
  const before = chosenEntry(core, folder);
  if (before !== undefined) core.chosenAt.delete(before[0]);
  core.chosenAt.set(folder, core.now());
}

function endedBeforeItsLastActivity(core: Conversations, session: TerminalSession): boolean {
  const endedAt = core.endedAt.get(session.id);
  return endedAt !== undefined && Date.parse(session.lastActivityAt) <= endedAt;
}

function followableSessions(core: Conversations, folder: string): TerminalSession[] {
  const { options } = core;
  return options
    .sessions()
    .filter(
      (session) =>
        session.termProgram === 'vscode' &&
        sameFolder(session.directory, folder) &&
        runsNow(options, session) &&
        !endedBeforeItsLastActivity(core, session),
    )
    .sort((left, right) => Date.parse(right.lastActivityAt) - Date.parse(left.lastActivityAt));
}

function choiceStillHolds(
  core: Conversations,
  { folder, followable }: { folder: string; followable: TerminalSession[] },
): boolean {
  const chosen = chosenEntry(core, folder);
  if (chosen === undefined) return false;
  const [key, chosenAt] = chosen;
  const attachedId = core.held.get(core.keyOf(folder))?.conversation.sessionId ?? null;
  const overtaken = startedAfter(followable, { kept: attachedId, since: chosenAt }) !== undefined;
  if (!overtaken) return true;
  core.chosenAt.delete(key);
  return false;
}

function startedAfter(
  followable: TerminalSession[],
  { kept, since }: { kept: string | null; since: number },
): TerminalSession | undefined {
  return followable.find((session) => session.id !== kept && Date.parse(session.startedAt) > since);
}

function sessionToFollow(
  core: Conversations,
  { folder, followable }: { folder: string; followable: TerminalSession[] },
): TerminalSession | undefined {
  const remembered = core.lastUsed.of(folder);
  const kept =
    remembered === null
      ? undefined
      : followable.find((session) => session.id === remembered.sessionId);
  if (remembered === null || kept === undefined) return followable[0];
  return startedAfter(followable, { kept: kept.id, since: Date.parse(remembered.usedAt) }) ?? kept;
}

function waitsForItsOwnSession(core: Conversations, folder: string): boolean {
  const here = core.held.get(core.keyOf(folder))?.conversation;
  const opening = [...core.opening.keys()].some((key) => sameFolder(key, folder));
  return opening || (here?.origin === 'opened' && here.sessionId === null);
}

function followTheFolder(core: Conversations, folder: string): void {
  if (waitsForItsOwnSession(core, folder)) return;
  const followable = followableSessions(core, folder);
  if (choiceStillHolds(core, { folder, followable })) return;
  const here = core.held.get(core.keyOf(folder))?.conversation ?? null;
  const target = sessionToFollow(core, { folder, followable });
  if (target === undefined) {
    const attachedEnded =
      here?.origin === 'running' &&
      here.sessionId !== null &&
      liveSession(core.options, here.sessionId) === undefined;
    if (attachedEnded) core.detach(folder, 'session_ended');
    return;
  }
  if (here?.sessionId === target.id) return;
  core.detach(folder, 'replaced');
  attachRunning(core, { folder, sessionId: target.id, live: target });
  if (core.lastUsed.of(folder)?.sessionId !== target.id) {
    rememberUse(core, { folder, sessionId: target.id });
  }
}

function attachFocused(core: Conversations, { folder, sessionId }: FocusedSession): void {
  const live = liveSession(core.options, sessionId);
  if (live?.termProgram !== 'vscode' || waitsForItsOwnSession(core, folder)) return;
  markChosen(core, folder);
  if (core.lastUsed.of(folder)?.sessionId !== sessionId) rememberUse(core, { folder, sessionId });
  if (core.held.get(core.keyOf(folder))?.conversation.sessionId === sessionId) return;
  core.detach(folder, 'replaced');
  attachRunning(core, { folder, sessionId, live });
}

function endAndFollow(core: Conversations, key: string): void {
  core.detach(key, 'session_ended');
  followTheFolder(core, key);
}

function writeOwnerOnly(file: string, text: string): string {
  writeFileSync(file, text, { mode: OWNER_ONLY_FILE });
  chmodSync(file, OWNER_ONLY_FILE);
  return file;
}

function conversationCommand(
  core: Conversations,
  purpose: Extract<TerminalPurpose, { kind: 'project_conversation' }>,
): TerminalCommand {
  const { options } = core;
  const token = core.opening.get(purpose.folder);
  if (token === undefined) throw new Refused(NO_OPENING);
  const curlFile = writeOwnerOnly(
    join(options.dataDirectory, `project-hook-curl-${token}.conf`),
    terminalHookCurlConfig(`${options.hookUrl}/${token}`, options.hookSecret),
  );
  const settingsFile = writeOwnerOnly(
    join(options.dataDirectory, `project-hooks-${token}.json`),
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
    shellQuoted(PROJECT_VOICE_RULE),
    ...sessionFlags(options.sessionOptions(purpose.folder)),
  ];
  return { command: parts.join(' '), directory: purpose.folder };
}

function markWaiting(
  core: Conversations,
  {
    entry,
    wait,
  }: { entry: Held; wait: { waitingFor: WaitKind | null; waitEnded?: WaitEnd | null } },
) {
  const waits = wait.waitingFor !== null;
  const { conversation } = entry;
  const waitEnded = wait.waitEnded ?? conversation.waitEnded ?? null;
  const same =
    (conversation.waitingInTerminal ?? false) === waits &&
    (conversation.waitingFor ?? null) === wait.waitingFor &&
    (conversation.waitEnded ?? null)?.at === waitEnded?.at;
  if (same) return;
  entry.conversation = {
    ...conversation,
    waitingInTerminal: waits,
    waitingFor: wait.waitingFor,
    waitEnded,
  };
  core.record(entry.conversation);
}

function hookTargetFor(core: Conversations, token: string): HookTarget | null {
  const found = [...core.held].find(([, entry]) => entry.token === token);
  if (found === undefined) return null;
  const [key, entry] = found;
  const waits = entry.hookWaits;
  return {
    brain: entry.brain,
    folder: () => entry.conversation.folder,
    ended: () => {
      endAndFollow(core, key);
    },
    waiting: (signal) => {
      markWaiting(core, { entry, wait: waits.after(signal) });
    },
    sessionSeen: (sessionId) => {
      if (entry.conversation.sessionId === sessionId) return;
      entry.conversation = {
        ...entry.conversation,
        sessionId,
        title: entry.conversation.title ?? core.titleOf(key, sessionId),
      };
      rememberUse(core, { folder: key, sessionId });
      core.record(entry.conversation);
    },
  };
}

function runningEntry(core: Conversations, sessionId: string): [string, Held] | undefined {
  return [...core.held].find(
    ([, entry]) =>
      entry.conversation.origin === 'running' && entry.conversation.sessionId === sessionId,
  );
}

function observedStop(hook: Observed): TerminalStop {
  return {
    transcriptPath: textOf(hook.transcript_path),
    lastMessage: textOf(hook.last_assistant_message),
    backgroundWork: Array.isArray(hook.background_tasks) && hook.background_tasks.length > 0,
    scheduledPrompts: scheduledPromptsOf(hook.session_crons),
    permissionMode: textOf(hook.permission_mode),
    effort: effortOf(hook.effort),
  };
}

function observedPrompt(hook: Observed): TerminalPrompt {
  return {
    prompt: textOf(hook.prompt) ?? '',
    transcriptPath: textOf(hook.transcript_path),
    source: textOf(hook.source),
    permissionMode: textOf(hook.permission_mode),
    effort: effortOf(hook.effort),
  };
}

function observeHook(core: Conversations, raw: unknown): void {
  const hook = (raw ?? {}) as Observed;
  const sessionId = textOf(hook.session_id);
  if (sessionId === null || textOf(hook.agent_id) !== null) return;
  if (hook.hook_event_name === 'SessionEnd') core.endedAt.set(sessionId, core.now());
  const found = runningEntry(core, sessionId);
  if (!found) return;
  const [key, entry] = found;
  switch (hook.hook_event_name) {
    case 'UserPromptSubmit':
      void entry.brain.prompted(observedPrompt(hook));
      return;
    case 'Stop':
    case 'StopFailure':
      entry.brain.stopped(observedStop(hook));
      return;
    case 'SessionEnd':
      endAndFollow(core, key);
      return;
    default:
  }
}

const VS_CODE = 'vscode';

function followedFolderOf(core: Conversations, folder: string | null): string | null {
  if (folder === null) return null;
  const followed = [...core.held.keys(), ...(core.front === null ? [] : [core.front])];
  return followed.find((key) => sameFolder(key, folder)) ?? null;
}

function guidedSessionOf(
  core: Conversations,
  { hook, place }: { hook: Observed; place: ObservedPlace },
): GuidedSession | null {
  const sessionId = textOf(hook.session_id);
  if (sessionId === null || textOf(hook.agent_id) !== null) return null;
  const attached = runningEntry(core, sessionId);
  if (attached !== undefined) return { sessionId, folder: attached[1].conversation.folder };
  if (place.termProgram !== VS_CODE) return null;
  const folder = followedFolderOf(core, textOf(hook.cwd));
  if (folder === null || openedByTheService(core, { folder, sessionId })) return null;
  return { sessionId, folder };
}

function openedByTheService(
  core: Conversations,
  { folder, sessionId }: { folder: string; sessionId: string },
): boolean {
  const here = core.held.get(core.keyOf(folder))?.conversation;
  if (here?.origin !== 'opened') return false;
  return here.sessionId === null || here.sessionId === sessionId;
}

function answerObservedHook(
  { core, notes }: { core: Conversations; notes: GuidanceNotes | null },
  { raw, place }: { raw: unknown; place: ObservedPlace },
): object | null {
  const hook = (raw ?? {}) as Observed;
  const session = notes === null ? null : guidedSessionOf(core, { hook, place });
  if (notes === null || session === null) return null;
  if (hook.hook_event_name === 'SessionStart') return sessionStartOutput(notes.atStart(session));
  if (hook.hook_event_name !== 'UserPromptSubmit') return null;
  const change = notes.changeSinceTold(session);
  return change === null ? null : promptOutput(change);
}

function retitle(core: Conversations, { entry, title }: { entry: Held; title: string | null }) {
  if (title === null || entry.conversation.title === title) return;
  entry.conversation = { ...entry.conversation, title };
  core.record(entry.conversation);
}

function followSeenSession(core: Conversations, session: TerminalSession): void {
  for (const [, entry] of core.held) {
    if (entry.conversation.sessionId !== session.id) continue;
    retitle(core, { entry, title: session.title });
    if (entry.conversation.origin !== 'running') continue;
    markWaiting(core, {
      entry,
      wait: {
        waitingFor: session.waiting === null ? null : waitKindOf(session.waiting),
        waitEnded: session.waitEnded ?? null,
      },
    });
  }
}

function watchTerminals(core: Conversations, event: EventEnvelope): void {
  if (event.type === 'terminal.session_seen') {
    followSeenSession(core, event.payload.session);
    return;
  }
  if (event.type === 'terminal.closed') {
    const found = [...core.held].find(
      ([, entry]) => entry.conversation.terminalId === event.payload.terminalId,
    );
    if (found) core.detach(found[0], 'terminal_closed');
    return;
  }
  if (event.type === 'terminal.session_closed') {
    const found = runningEntry(core, event.payload.terminalId);
    if (found) endAndFollow(core, found[0]);
  }
}

export function createProjectConversations(
  options: ProjectConversationsOptions,
): ProjectConversationsService {
  const core = createConversations(options);
  const newToken = options.newToken ?? (() => randomBytes(TOKEN_BYTES).toString('hex'));
  const notes = options.sessionGuidance ? createGuidanceNotes(options.sessionGuidance) : null;
  return {
    list: core.list,
    attach: createAttach(core, newToken),
    detach: (folder, reason) => {
      if (reason === 'asked') markChosen(core, folder);
      return core.detach(folder, reason);
    },
    follow: (folder) => {
      bringToFront(core, folder);
    },
    followSession: (focused) => {
      attachFocused(core, focused);
      bringToFront(core, focused.folder);
    },
    followBehind: (folder) => {
      followBehind(core, folder);
    },
    commandFor: (purpose) => conversationCommand(core, purpose),
    current: (folder) => core.held.get(core.keyOf(folder)) ?? null,
    hookTarget: (token) => hookTargetFor(core, token),
    observed: (raw) => {
      observeHook(core, raw);
    },
    answerObserved: (raw, place) => answerObservedHook({ core, notes }, { raw, place }),
    watch: (event) => {
      watchTerminals(core, event);
    },
    listen: (listener) => {
      core.listeners.add(listener);
      return () => {
        core.listeners.delete(listener);
      };
    },
    interrupt: (turnId) => {
      for (const [, entry] of core.held) entry.brain.interrupt(turnId);
    },
  };
}
