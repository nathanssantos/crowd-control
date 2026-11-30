import {
  type AssistantRuntime,
  type Brain,
  type MicrophoneUtterance,
  type PersonaForTurn,
  createAssistantRuntime,
  createScriptedBrain,
  createScriptedVoice,
  type RuntimeClock,
  type ScriptedVoice,
  withBody,
  withFrontMatter,
  type AnnounceOutcome,
  type TalkOutcome,
  VOICE_SIMULATIONS,
  type VoiceSimulation,
} from '@crowd-control/assistant-runtime';
import type { PipelineSettings } from '@crowd-control/assistant-voice-pipeline';
import { assistantOfWindow, assistantViewOf } from '@crowd-control/core';
import {
  ASSISTANT_STREAM,
  type AssistantMode,
  type EventEnvelope,
  type AssistantSnapshot,
  type AssistantSettings,
  type AssistantSettingsPatch,
  type AssistantStatus,
  type AssistantWindowStatus,
  assistantSettingsOf,
  FALLBACK_ASSISTANT_MODELS,
  NO_WINDOW,
  settingsWithIdentity,
  settingsWithProjectVoice,
  type ProjectVoice,
  ROOT_ASSISTANT_ID,
  type FolderAssistant,
  type IdentityPatch,
  type PersonaView,
  type RestoredPersona,
  type SimulateBody,
  type SimulatedAnswer,
  ITEM_LIFE_MS,
  type ProposalItem,
  type TalkAction,
  wakePhrasesOf,
  type AssistantConversations,
  type ProjectConversation,
  WINDOW_ACTION_PARAMETER,
  type WindowAction,
  type AssistantVoice,
} from '@crowd-control/protocol';
import type { EventStore } from '../event-store.ts';
import type { WorkspaceManager } from '../workspace-manager.ts';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { assistantHomeOf } from '../assistant-home.ts';
import type { ProjectConversationChoice } from './project-conversation-choice.ts';
import { conversationsOf } from './conversations.ts';
import { createScriptedProjectConversations } from './scripted-project-conversations.ts';
import type { PendingRequestPort } from './pending-request-port.ts';
import {
  createScriptedVoiceCatalog,
  type VoiceCatalog,
  type VoiceInstallOutcome,
} from './voice-catalog.ts';
import { dictationGlossary, generalGlossary } from './glossary.ts';
import { createPipelineVoiceCatalog, voiceRefusal } from './pipeline-voice-catalog.ts';
import { createLevelsBroadcast, type LevelsBroadcast } from './levels-broadcast.ts';
import { folderAssistants } from './folder-assistants.ts';
import { createPersonaFile, type PersonaChange, type PersonaFile } from './persona-file.ts';
import type { ProjectVoices } from './project-voices.ts';
import { sameFolder } from '../assistant-brain/project-conversation.ts';
import {
  deferredVoice,
  chosenFromMenu,
  menuSignature,
  type NativeVoice,
  type NativeVoiceStart,
  type NativeWindowState,
  voiceProblemOf,
  OPEN_IN_CLAUDE_CODE_MENU_ID,
  TAKE_BACK_MENU_ID,
  windowMenu,
  windowStatusOf,
} from './native-voice.ts';
import { createScriptedService, type ScriptedService } from './scripted-service.ts';
import { createWakeDiagnostics, type WakeDiagnostics } from './wake-diagnostics.ts';

export type WindowOutcome = 'shown' | 'hidden' | 'unavailable';
export type ChooseConversationOutcome = 'chosen' | 'handed_over' | 'unknown';

export interface AssistantHost {
  mode: AssistantMode;
  snapshot: () => AssistantSnapshot;
  talk: (action: TalkAction) => TalkOutcome;
  dictate: (action: TalkAction, sessionId: string) => TalkOutcome;
  announce: (text: string, voice?: string) => AnnounceOutcome;
  showWindow: (
    visible: boolean,
    shown?: { format?: 'widget' | 'window'; action?: WindowAction },
  ) => WindowOutcome;
  handOver: (terminalId: string | null) => void;
  setProjectConversation: (conversation: ProjectConversation | null) => void;
  home: () => string;
  setMuted: (muted: boolean) => AssistantStatus;
  stopSpeaking: () => void;
  interruptRootTurn: () => void;
  simulate: ((body: SimulateBody) => SimulatedAnswer) | null;
  scriptedService: ScriptedService | null;
  persona: () => PersonaView;
  personaForTurn: () => PersonaForTurn;
  restorePersona: () => RestoredPersona;
  changeIdentity: (patch: IdentityPatch) => PersonaView;
  personaText: () => string;
  changePersona: (change: PersonaChange) => PersonaView;
  assistants: () => FolderAssistant[];
  windowAssistant: (folders: readonly string[], windowId: string | null) => FolderAssistant | null;
  windowFolder: () => string | null;
  conversations: () => AssistantConversations;
  voices: () => readonly AssistantVoice[] | null;
  voiceRefusal: (voiceId: string) => string | null;
  voice: () => string;
  scriptedProjects: ProjectConversationChoice | null;
  pendingRequests: PendingRequestPort;
  installVoice: (voiceId: string) => Promise<VoiceInstallOutcome | null>;
  wakeDiagnostics: () => WakeDiagnostics | null;
  chooseConversation: (sessionId: string | null) => ChooseConversationOutcome;
  saveProjectVoice: (voice: string) => boolean;
  levels: Pick<LevelsBroadcast, 'subscribe'>;
  start: () => void;
  stop: () => Promise<void>;
}

export interface AssistantHostOptions {
  mode: AssistantMode;
  browseRoot: string;
  fixedHome?: string | null;
  startVoice?: (settings: () => PipelineSettings) => Promise<NativeVoiceStart>;
  faceAddress?: () => { url: string; token: string };
  log?: (message: string) => void;
  manager: WorkspaceManager;
  store: Pick<EventStore, 'subscribe' | 'readStream'>;
  newId: () => string;
  now: () => Date;
  clock?: RuntimeClock;
  levels?: LevelsBroadcast;
  defaultPersona?: string;
  brain?: Brain | null;
  takeUtterance?: (utterance: MicrophoneUtterance) => boolean;
  takeBack?: () => boolean;
  scriptedVoice?: boolean;
  openInClaudeCode?: () => Promise<{ opened: { inVsCode: boolean } }>;
  voiceCatalog?: VoiceCatalog;
  projectVoices?: ProjectVoices;
}

const OWNER_ONLY_DIRECTORY = 0o700;
const MID_TURN: ReadonlySet<string> = new Set(['thinking', 'speaking']);
const SIMULATED_SESSION = 'simulated';

export const realClock: RuntimeClock = timerClock(() => new Date());

function frontMatterOf(patch: IdentityPatch): Record<string, string> {
  return {
    ...(patch.name === undefined ? {} : { name: patch.name }),
    ...(patch.wakePhrases === undefined ? {} : { wake: patch.wakePhrases.join(', ') }),
    ...(patch.voice === undefined ? {} : { voice: patch.voice }),
    ...(patch.color === undefined || patch.color === null ? {} : { color: patch.color }),
    ...(patch.model === undefined ? {} : { model: patch.model }),
  };
}

function timerClock(now: () => Date): RuntimeClock {
  return {
    now,
    after: (delayMs, task) => {
      const timer = setTimeout(task, delayMs);
      timer.unref();
      return () => {
        clearTimeout(timer);
      };
    },
  };
}

type WindowShown = NonNullable<Parameters<AssistantHost['showWindow']>[1]>;

interface AssistantChange {
  from: FolderAssistant;
  to: FolderAssistant;
  windowId: string | null;
}

interface HostState {
  native: NativeVoice | null;
  stopped: boolean;
  startedTimes: number;
  windowStatus: AssistantWindowStatus;
  nativeWindow: NativeWindowState | null;
  menuSent: string;
  windowFolders: readonly string[];
  voiceCatalog: VoiceCatalog | null;
  wakeDiagnostics: WakeDiagnostics | null;
  activeAssistant: FolderAssistant | null;
  projectVoice: ProjectVoice | null;
  changeWaiting: AssistantChange | null;
  stopWatching: () => void;
  stopListening: () => void;
  stopFollowingWindow: () => void;
  watchedPath: string;
}

interface HostBasics {
  options: AssistantHostOptions;
  state: HostState;
  clock: RuntimeClock;
  levels: LevelsBroadcast;
  scripted: boolean;
  voice: ScriptedVoice | null;
  scriptedService: ScriptedService | null;
  deferred: ReturnType<typeof deferredVoice> | null;
  log: (message: string) => void;
  home: () => string;
  projectsFolder: () => string;
  persona: PersonaFile;
  settings: () => AssistantSettings;
  listAssistants: () => FolderAssistant[];
}

interface HostParts extends HostBasics {
  runtime: AssistantRuntime;
  warn: (what: string) => (error: unknown) => void;
}

function initialHostState(options: AssistantHostOptions, scripted: boolean): HostState {
  return {
    native: null,
    stopped: false,
    startedTimes: 0,
    windowStatus: NO_WINDOW,
    nativeWindow: null,
    menuSent: '',
    windowFolders: [],
    voiceCatalog: options.voiceCatalog ?? (scripted ? createScriptedVoiceCatalog() : null),
    wakeDiagnostics: null,
    activeAssistant: null,
    projectVoice: null,
    changeWaiting: null,
    stopWatching: () => undefined,
    stopListening: () => undefined,
    stopFollowingWindow: () => undefined,
    watchedPath: '',
  };
}

function hostHome(options: AssistantHostOptions): () => string {
  return () => {
    const workspaceSettings = options.manager.snapshot().settings;
    const folder = assistantHomeOf({
      chosenHome: options.fixedHome ?? assistantSettingsOf(workspaceSettings).home,
      projectsFolder: workspaceSettings.projectsFolder ?? options.browseRoot,
    });
    mkdirSync(folder, { recursive: true, mode: OWNER_ONLY_DIRECTORY });
    return folder;
  };
}

function hostPersona(options: AssistantHostOptions, projectsFolder: () => string): PersonaFile {
  const { manager } = options;
  return createPersonaFile({
    folder: projectsFolder,
    settings: () => assistantSettingsOf(manager.snapshot().settings),
    now: options.now,
    onLoaded: (view) => {
      manager.recordPersona(view);
    },
    ...(options.defaultPersona === undefined ? {} : { defaultSource: options.defaultPersona }),
  });
}

function hostVoices(options: AssistantHostOptions, clock: RuntimeClock) {
  const scripted = options.mode === 'scripted';
  const { manager, newId, now } = options;
  const voice: ScriptedVoice | null =
    scripted || options.scriptedVoice === true ? createScriptedVoice({ clock, newId }) : null;
  return {
    scripted,
    voice,
    scriptedService: scripted ? createScriptedService({ manager, newId, now }) : null,
    deferred: voice === null && options.startVoice !== undefined ? deferredVoice() : null,
  };
}

function createHostBasics(options: AssistantHostOptions): HostBasics {
  const { manager } = options;
  const clock = options.clock ?? timerClock(options.now);
  const voices = hostVoices(options, clock);
  const projectsFolder = () => manager.snapshot().settings.projectsFolder ?? options.browseRoot;
  const persona = hostPersona(options, projectsFolder);
  const state = initialHostState(options, voices.scripted);
  const settings = () =>
    settingsWithProjectVoice(
      settingsWithIdentity(assistantSettingsOf(manager.snapshot().settings), persona.identity()),
      state.projectVoice,
    );
  return {
    options,
    ...voices,
    state,
    clock,
    levels: options.levels ?? createLevelsBroadcast(),
    log: options.log ?? ((message: string) => process.stderr.write(`${message}\n`)),
    home: hostHome(options),
    projectsFolder,
    persona,
    settings,
    listAssistants: () =>
      folderAssistants({
        projectsFolder: projectsFolder(),
        rootName: settings().name,
        projects: manager.knownProjects(),
      }),
  };
}

function announceChange({ options, state }: HostBasics): void {
  if (state.changeWaiting === null) return;
  const change = state.changeWaiting;
  state.changeWaiting = null;
  options.manager.recordAssistantEvent({
    type: 'assistant.window_assistant_changed',
    payload: change,
  });
}

function createHostRuntime(basics: HostBasics): AssistantRuntime {
  const { options, clock, persona, levels } = basics;
  const { manager } = options;
  return createAssistantRuntime({
    voice: basics.voice ?? basics.deferred?.pipeline ?? null,
    brain: basics.scripted ? createScriptedBrain({ clock }) : (options.brain ?? null),
    ...(options.takeUtterance ? { takeUtterance: options.takeUtterance } : {}),
    settings: basics.settings,
    persona: () => persona.current(),
    clock,
    newId: options.newId,
    onStatus: (status) => {
      manager.recordAssistantStatus(status);
      if (!MID_TURN.has(status.state)) announceChange(basics);
    },
    onCaption: (caption) => {
      manager.recordAssistantCaption(caption);
    },
    onLevels: (frame) => {
      levels.publish(frame);
    },
    changeSettings: (patch) => {
      manager.updateSettings({ assistant: patch });
    },
    onDictation: (heard) => {
      manager.recordDictation(heard);
    },
  });
}

function followHandOver(runtime: AssistantRuntime, event: EventEnvelope): void {
  if (event.type === 'assistant.handed_over') runtime.setHandedOver(event.payload.terminalId);
  if (event.type === 'assistant.taken_back') runtime.setHandedOver(null);
  if (event.type === 'assistant.terminal_seen') {
    runtime.setTerminalPermissionMode(event.payload.permissionMode);
  }
}

function setWindow({ state, runtime }: HostParts, next: AssistantWindowStatus): void {
  state.windowStatus = next;
  runtime.setWindow(next);
}

function pipelineSettingsOf({ settings, runtime, options }: HostParts): PipelineSettings {
  const current = settings();
  const dictatingFor = runtime.status().dictatingFor;
  const workspace = options.manager.snapshot();
  return {
    name: current.name,
    wakePhrases: current.wakePhrases,
    voice: current.voice,
    endOfSpeechMs: current.endOfSpeechMs,
    rate: current.speechRate,
    glossary:
      dictatingFor === null
        ? generalGlossary(workspace)
        : dictationGlossary(workspace, dictatingFor),
  };
}

function menuChoices({ settings, runtime, state }: HostParts) {
  return {
    models: FALLBACK_ASSISTANT_MODELS,
    model: settings().model,
    effort: settings().effort,
    handedOver: runtime.status().handedOverTo !== null,
    voices: state.voiceCatalog?.list() ?? [],
    voice: settings().voice,
  };
}

function sendMenu(parts: HostParts, windowState: NativeWindowState | null): void {
  const { state } = parts;
  if (state.native === null) return;
  const signature = windowState === null ? '' : menuSignature(windowState, menuChoices(parts));
  if (windowState !== null && signature === state.menuSent) return;
  state.menuSent = signature;
  void state.native
    .setWindowMenu(windowMenu(windowState, menuChoices(parts)))
    .catch(parts.warn('window menu'));
}

function projectFolderOfWindow({ state, projectsFolder }: HostBasics): string | null {
  const folder = state.windowFolders[0];
  if (folder === undefined || state.activeAssistant?.id !== ROOT_ASSISTANT_ID) return null;
  return sameFolder(folder, projectsFolder()) ? null : folder;
}

function projectVoiceNow(basics: HostBasics): ProjectVoice | null {
  const folder = projectFolderOfWindow(basics);
  if (folder === null) return null;
  const voice = basics.options.projectVoices?.voiceOf(folder) ?? null;
  return voice === null ? null : { folder, voice };
}

function sameProjectVoice(left: ProjectVoice | null, right: ProjectVoice | null): boolean {
  return left?.folder === right?.folder && left?.voice === right?.voice;
}

function recordProjectVoice({ options }: HostBasics, projectVoice: ProjectVoice | null): void {
  const shown = assistantViewOf(options.manager.snapshot()).projectVoice;
  if (sameProjectVoice(shown, projectVoice)) return;
  options.manager.recordAssistantEvent({
    type: 'assistant.project_voice_changed',
    payload: { projectVoice },
  });
}

function refreshProjectVoice(parts: HostParts): void {
  const { state, runtime } = parts;
  const next = projectVoiceNow(parts);
  const changed = !sameProjectVoice(state.projectVoice, next);
  state.projectVoice = next;
  recordProjectVoice(parts, next);
  if (!changed) return;
  runtime.settingsChanged();
  state.native?.settingsChanged();
  sendMenu(parts, state.nativeWindow);
}

function saveProjectVoiceOf(parts: HostParts, voice: string): boolean {
  const folder = projectFolderOfWindow(parts);
  const voices = parts.options.projectVoices;
  if (folder === null || voices === undefined) return false;
  voices.keep(folder, voice);
  refreshProjectVoice(parts);
  return true;
}

function changeIdentityOf(parts: HostParts, patch: IdentityPatch): PersonaView {
  const { voice, ...withoutVoice } = patch;
  const savedForProject = voice !== undefined && saveProjectVoiceOf(parts, voice);
  return writeIdentity(parts, savedForProject ? withoutVoice : patch);
}

function writeIdentity(parts: HostParts, patch: IdentityPatch): PersonaView {
  const { persona, runtime, state } = parts;
  if (Object.keys(patch).length === 0) return persona.reload();
  persona.reload();
  const file = persona.path();
  writeFileSync(file, withFrontMatter(readFileSync(file, 'utf8'), frontMatterOf(patch)));
  const view = persona.reload();
  runtime.settingsChanged();
  state.native?.settingsChanged();
  sendMenu(parts, state.nativeWindow);
  return view;
}

function changePersonaOf({ persona, runtime }: HostParts, change: PersonaChange): PersonaView {
  persona.reload();
  const file = persona.path();
  const traits = Object.fromEntries(
    Object.entries(change.traits ?? {}).map(([trait, value]) => [trait, String(value)]),
  );
  const withTraits = withFrontMatter(readFileSync(file, 'utf8'), traits);
  writeFileSync(file, change.text === undefined ? withTraits : withBody(withTraits, change.text));
  const view = persona.reload();
  runtime.settingsChanged();
  return view;
}

async function showNativeWindow(
  parts: HostParts,
  {
    voiceRunning,
    visible,
    shown,
  }: { voiceRunning: NativeVoice; visible: boolean; shown: WindowShown },
): Promise<void> {
  if (!visible) {
    await voiceRunning.hideWindow();
    return;
  }
  const address = parts.options.faceAddress?.();
  if (address === undefined) return;
  const url = new URL(address.url);
  if (shown.action !== undefined) url.searchParams.set(WINDOW_ACTION_PARAMETER, shown.action);
  await voiceRunning.showWindow({
    url: url.toString(),
    token: address.token,
    ...(shown.format === undefined ? {} : { mode: shown.format }),
  });
  if (parts.state.nativeWindow === null) await voiceRunning.setWindowInteractive(true);
  parts.state.menuSent = '';
  sendMenu(parts, parts.state.nativeWindow);
}

function openInClaudeCodeFromMenu(parts: HostParts): void {
  const { options, state, warn } = parts;
  const showTheCommand = () => {
    if (state.native === null) return;
    void showNativeWindow(parts, {
      voiceRunning: state.native,
      visible: true,
      shown: { format: 'window', action: 'open_in_claude_code' },
    }).catch(warn('window'));
  };
  if (options.openInClaudeCode === undefined) {
    showTheCommand();
    return;
  }
  void options
    .openInClaudeCode()
    .then(({ opened }) => {
      if (!opened.inVsCode) showTheCommand();
    })
    .catch(warn('open in Claude Code'));
}

function chooseFromMenu(parts: HostParts, id: string): void {
  const { options, persona } = parts;
  if (id === OPEN_IN_CLAUDE_CODE_MENU_ID) {
    openInClaudeCodeFromMenu(parts);
    return;
  }
  if (id === TAKE_BACK_MENU_ID) {
    options.takeBack?.();
    return;
  }
  const chosen = chosenFromMenu(id);
  if (chosen === null) return;
  if ('model' in chosen && persona.identity().model !== undefined) {
    changeIdentityOf(parts, { model: chosen.model });
    return;
  }
  if ('voice' in chosen && saveProjectVoiceOf(parts, chosen.voice)) return;
  if ('voice' in chosen && persona.identity().voice !== undefined) {
    changeIdentityOf(parts, { voice: chosen.voice });
    return;
  }
  options.manager.updateSettings({ assistant: chosen as AssistantSettingsPatch });
}

function followWindow(parts: HostParts, voiceRunning: NativeVoice): () => void {
  return voiceRunning.listenWindow((event) => {
    if (event.kind === 'changed') {
      parts.state.nativeWindow = event.state;
      setWindow(parts, windowStatusOf(event.state));
      sendMenu(parts, event.state);
    } else if (event.kind === 'menu_selected') {
      chooseFromMenu(parts, event.id);
    }
  });
}

function adoptNativeVoice(parts: HostParts, running: NativeVoice): void {
  const { state, warn } = parts;
  state.native = running;
  if (state.voiceCatalog === null) {
    const catalog = createPipelineVoiceCatalog(running, () => {
      if (state.nativeWindow !== null) sendMenu(parts, state.nativeWindow);
    });
    state.voiceCatalog = catalog;
    void catalog.refresh().catch(warn('voices'));
  }
  parts.deferred?.attach(running);
  state.wakeDiagnostics = createWakeDiagnostics(running, parts.clock);
  state.stopFollowingWindow = followWindow(parts, running);
  parts.runtime.setVoiceProblem(null);
  setWindow(parts, { ...state.windowStatus, available: true });
}

async function startNativeVoice(
  parts: HostParts,
  start: NonNullable<AssistantHostOptions['startVoice']>,
): Promise<void> {
  const { runtime } = parts;
  const startedAs = parts.state.startedTimes;
  runtime.setVoiceProblem('voice_starting');
  const started = await start(() => pipelineSettingsOf(parts)).catch(
    (error: unknown): NativeVoiceStart => ({
      available: false,
      reason: 'start_failed',
      detail: String(error),
    }),
  );
  const outdated = parts.state.stopped || parts.state.startedTimes !== startedAs;
  if (!started.available) {
    if (outdated) return;
    parts.deferred?.drop();
    parts.log(`The assistant voice is unavailable (${started.reason}): ${started.detail}`);
    runtime.setVoiceProblem(voiceProblemOf(started.reason));
    return;
  }
  if (outdated) {
    await started.voice.stop();
    return;
  }
  adoptNativeVoice(parts, started.voice);
}

function proposed(
  { options }: HostParts,
  body: Extract<SimulateBody, { kind: 'propose' }>,
): SimulatedAnswer {
  const { newId } = options;
  const at = options.now();
  const item: ProposalItem = {
    id: newId(),
    assistantId: ROOT_ASSISTANT_ID,
    toolName: 'simulated',
    gateClass: body.gateClass,
    payload: {},
    payloadDigest: newId(),
    summary: body.summary,
    spoken: body.summary,
    state: 'proposed',
    proposedAt: at.toISOString(),
    shownAt: null,
    readOutEndedAt: null,
    expiresAt: new Date(at.getTime() + ITEM_LIFE_MS).toISOString(),
    ceilingAt: new Date(at.getTime() + ITEM_LIFE_MS).toISOString(),
    replaces: null,
    setting: body.setting ?? null,
    undo: false,
  };
  options.manager.recordAssistantEvent({ type: 'assistant.gate.proposed', payload: { item } });
  return { heard: true };
}

function simulatedHandOver(
  terminalId: string | null,
): Parameters<WorkspaceManager['recordAssistantEvent']>[0] {
  return terminalId === null
    ? { type: 'assistant.taken_back', payload: { sessionId: SIMULATED_SESSION, reason: 'asked' } }
    : {
        type: 'assistant.handed_over',
        payload: { terminalId, sessionId: SIMULATED_SESSION },
      };
}

function simulateWith(
  parts: HostParts,
  scriptedVoice: ScriptedVoice,
): (body: SimulateBody) => SimulatedAnswer {
  return (body) => {
    if (isVoiceSimulation(body)) return scriptedVoice.simulate(body);
    switch (body.kind) {
      case 'propose':
        return proposed(parts, body);
      case 'hand_over':
        parts.options.manager.recordAssistantEvent(simulatedHandOver(body.terminalId));
        return { heard: true };
      case 'command':
        parts.scriptedService?.requestCommand(body.command);
        return { heard: true };
      case 'helper':
        setWindow(parts, {
          ...parts.state.windowStatus,
          available: body.installed,
          visible: false,
        });
        return { heard: true };
      case 'pending_request':
        parts.runtime.holdRequest(body.text);
        return { heard: true };
    }
  };
}

function watchPersona({ persona, state }: HostParts): void {
  if (persona.path() === state.watchedPath) return;
  state.stopWatching();
  state.watchedPath = persona.path();
  state.stopWatching = persona.watch();
  persona.reload();
}

function windowAssistantOf(
  parts: HostParts,
  window: { folders: readonly string[]; windowId: string | null },
): FolderAssistant | null {
  const found = adoptWindowAssistant(parts, window);
  refreshProjectVoice(parts);
  return found;
}

function adoptWindowAssistant(
  parts: HostParts,
  { folders, windowId }: { folders: readonly string[]; windowId: string | null },
): FolderAssistant | null {
  const { state, runtime } = parts;
  state.windowFolders = folders;
  const found = assistantOfWindow(parts.listAssistants(), {
    workspaceFolders: folders,
    rootId: ROOT_ASSISTANT_ID,
  });
  if (found === null) return null;
  const before = state.activeAssistant;
  state.activeAssistant = found;
  if (before === null || before.id === found.id) return found;
  state.changeWaiting = { from: state.changeWaiting?.from ?? before, to: found, windowId };
  if (state.changeWaiting.from.id === found.id) state.changeWaiting = null;
  else if (!MID_TURN.has(runtime.status().state)) announceChange(parts);
  return found;
}

function conversationFolder({ state, home }: HostParts): string {
  return state.activeAssistant?.folder ?? home();
}

function chooseConversationOf(
  parts: HostParts,
  sessionId: string | null,
): ChooseConversationOutcome {
  const { options, runtime } = parts;
  if (runtime.status().handedOverTo !== null) return 'handed_over';
  const folder = conversationFolder(parts);
  const known = conversationsOf(options.store.readStream(ASSISTANT_STREAM, 0), folder);
  if (sessionId !== null && !known.conversations.some((each) => each.sessionId === sessionId)) {
    return 'unknown';
  }
  options.manager.recordAssistantEvent({
    type: 'assistant.conversation_chosen',
    payload: { folder, sessionId },
  });
  return 'chosen';
}

function followSettings(parts: HostParts): void {
  queueMicrotask(() => {
    watchPersona(parts);
    parts.runtime.settingsChanged();
    parts.state.native?.settingsChanged();
    sendMenu(parts, parts.state.nativeWindow);
  });
}

function startHost(parts: HostParts): void {
  const { options, runtime, state } = parts;
  state.stopped = false;
  state.startedTimes += 1;
  watchPersona(parts);
  state.stopListening = options.store.subscribe((event) => {
    if (
      event.type === 'assistant.handed_over' ||
      event.type === 'assistant.taken_back' ||
      event.type === 'assistant.terminal_seen'
    ) {
      followHandOver(runtime, event);
      return;
    }
    if (event.type === 'workspace.settings_changed') followSettings(parts);
  });
  runtime.start();
  refreshProjectVoice(parts);
  const lastHandOver = options.store
    .readStream(ASSISTANT_STREAM, 0)
    .filter(
      (event) => event.type === 'assistant.handed_over' || event.type === 'assistant.taken_back',
    )
    .at(-1);
  if (lastHandOver !== undefined) followHandOver(runtime, lastHandOver);
  runtime.setWindow(state.windowStatus);
  if (parts.deferred !== null && options.startVoice !== undefined) {
    void startNativeVoice(parts, options.startVoice);
  }
}

function forgetVoice({ state, options, deferred }: HostParts): void {
  const voiceStarted = state.native !== null;
  state.native = null;
  state.nativeWindow = null;
  state.menuSent = '';
  state.windowStatus = NO_WINDOW;
  if (voiceStarted && options.voiceCatalog === undefined) state.voiceCatalog = null;
  deferred?.detach();
}

async function stopHost(parts: HostParts): Promise<void> {
  const { state } = parts;
  state.stopped = true;
  state.stopListening();
  state.stopWatching();
  state.stopFollowingWindow();
  state.stopListening = () => undefined;
  state.stopWatching = () => undefined;
  state.stopFollowingWindow = () => undefined;
  state.watchedPath = '';
  state.wakeDiagnostics?.stop();
  state.wakeDiagnostics = null;
  parts.runtime.dispose();
  const running = state.native;
  forgetVoice(parts);
  await running?.stop().catch(parts.warn('stop'));
}

function showWindowOf(
  parts: HostParts,
  { visible, shown }: { visible: boolean; shown: WindowShown },
): WindowOutcome {
  const { state } = parts;
  if (!state.windowStatus.available) return 'unavailable';
  if (state.native === null) setWindow(parts, { ...state.windowStatus, visible });
  else {
    void showNativeWindow(parts, { voiceRunning: state.native, visible, shown }).catch(
      parts.warn('window'),
    );
  }
  return visible ? 'shown' : 'hidden';
}

function createHostParts(options: AssistantHostOptions): HostParts {
  const basics = createHostBasics(options);
  const warn = (what: string) => (error: unknown) => {
    basics.log(`The assistant voice could not do ${what}: ${String(error)}`);
  };
  return { ...basics, runtime: createHostRuntime(basics), warn };
}

function voiceMethods(parts: HostParts) {
  const { state, runtime, settings } = parts;
  return {
    voices: () => state.voiceCatalog?.list() ?? null,
    voiceRefusal: (voiceId: string) => voiceRefusal(state.voiceCatalog?.list() ?? [], voiceId),
    voice: () => settings().voice,
    pendingRequests: {
      act: (action: Parameters<PendingRequestPort['act']>[0]) =>
        runtime.settlePendingRequest(action) ? ('done' as const) : ('none' as const),
    },
    installVoice: async (voiceId: string) => {
      if (state.voiceCatalog === null) return null;
      const outcome = await state.voiceCatalog.install(voiceId);
      state.menuSent = '';
      sendMenu(parts, state.nativeWindow);
      return outcome;
    },
    wakeDiagnostics: () => state.wakeDiagnostics,
  };
}

function runtimeMethods({ runtime, options }: HostParts) {
  return {
    talk: (action: TalkAction) => runtime.talk(action),
    announce: (text: string, voice?: string) => runtime.announce(text, voice),
    dictate: (action: TalkAction, sessionId: string) =>
      runtime.dictate(action, {
        sessionId,
        glossary: dictationGlossary(options.manager.snapshot(), sessionId),
      }),
    setProjectConversation: (conversation: ProjectConversation | null) => {
      runtime.setProjectConversation(conversation);
    },
    handOver: (terminalId: string | null) => {
      runtime.setHandedOver(terminalId);
    },
    setMuted: (muted: boolean) => {
      runtime.setMuted(muted);
      return runtime.status();
    },
    stopSpeaking: () => {
      runtime.stopSpeaking();
    },
    interruptRootTurn: () => {
      runtime.interruptRootTurn();
    },
  };
}

function personaMethods(parts: HostParts) {
  const { persona } = parts;
  return {
    persona: () => persona.reload(),
    personaForTurn: () => persona.current(),
    restorePersona: () => persona.restore(),
    changeIdentity: (patch: IdentityPatch) => changeIdentityOf(parts, patch),
    personaText: () => {
      persona.reload();
      return persona.text();
    },
    changePersona: (change: PersonaChange) => changePersonaOf(parts, change),
  };
}

export function createAssistantHost(options: AssistantHostOptions): AssistantHost {
  const parts = createHostParts(options);
  const { state, runtime, settings } = parts;
  return {
    mode: options.mode,
    snapshot: () => {
      const current = settings();
      return {
        mode: options.mode,
        settings: current,
        wakePhrases: wakePhrasesOf(current),
        view: assistantViewOf(options.manager.snapshot()),
      };
    },
    ...runtimeMethods(parts),
    ...personaMethods(parts),
    ...voiceMethods(parts),
    showWindow: (visible, shown = {}) => showWindowOf(parts, { visible, shown }),
    home: parts.home,
    simulate: parts.voice === null ? null : simulateWith(parts, parts.voice),
    scriptedService: parts.scriptedService,
    windowFolder: () => state.windowFolders[0] ?? null,
    windowAssistant: (folders, windowId) => windowAssistantOf(parts, { folders, windowId }),
    assistants: parts.listAssistants,
    scriptedProjects: parts.scripted
      ? createScriptedProjectConversations((conversation) => {
          runtime.setProjectConversation(conversation);
        })
      : null,
    conversations: () =>
      conversationsOf(options.store.readStream(ASSISTANT_STREAM, 0), conversationFolder(parts)),
    chooseConversation: (sessionId) => chooseConversationOf(parts, sessionId),
    saveProjectVoice: (voice) => saveProjectVoiceOf(parts, voice),
    levels: parts.levels,
    start: () => {
      startHost(parts);
    },
    stop: () => stopHost(parts),
  };
}

function isVoiceSimulation(body: SimulateBody): body is VoiceSimulation {
  return (VOICE_SIMULATIONS as readonly string[]).includes(body.kind);
}
