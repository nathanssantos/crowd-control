import {
  type AssistantRuntime,
  type Brain,
  createBrainRouting,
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
  type VoiceProblem,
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
import type { AttachOutcome } from './attached-images.ts';
import {
  createFaceAttachments,
  type FaceAttachments,
  typingIntoScriptedSessions,
} from './face-attachments.ts';
import { createWakeDiagnostics, type WakeDiagnostics } from './wake-diagnostics.ts';
import type { WindowMemory } from './window-memory.ts';
import { followAudioDevices, recordAudioDevices } from './audio-devices.ts';
import {
  createWindowFaces,
  type FaceLink,
  type FaceRuntimeParts,
  type WindowFace,
  type WindowFaces,
} from './window-faces.ts';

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
  setFolderConversation: (folder: string, conversation: ProjectConversation | null) => void;
  home: () => string;
  setMuted: (muted: boolean) => AssistantStatus;
  stopSpeaking: (folder?: string) => void;
  interruptRootTurn: (folder?: string) => void;
  simulate: ((body: SimulateBody) => SimulatedAnswer) | null;
  scriptedService: ScriptedService | null;
  persona: () => PersonaView;
  personaForTurn: () => PersonaForTurn;
  restorePersona: () => RestoredPersona;
  changeIdentity: (patch: IdentityPatch) => PersonaView;
  personaText: () => string;
  changePersona: (change: PersonaChange) => PersonaView;
  assistants: () => FolderAssistant[];
  windowAssistant: (folders: readonly string[]) => FolderAssistant | null;
  placeWindowFace: (folder: string) => void;
  windowFolder: () => string | null;
  conversations: () => AssistantConversations;
  voices: () => readonly AssistantVoice[] | null;
  voiceRefusal: (voiceId: string) => string | null;
  voice: () => string;
  voiceOfFolder: (folder: string | null) => string;
  scriptedProjects: ProjectConversationChoice | null;
  pendingRequests: PendingRequestPort;
  installVoice: (voiceId: string) => Promise<VoiceInstallOutcome | null>;
  wakeDiagnostics: () => WakeDiagnostics | null;
  chooseConversation: (sessionId: string | null) => ChooseConversationOutcome;
  saveProjectVoice: (voice: string) => boolean;
  attachImage: (bytes: Buffer, folder?: string) => AttachOutcome;
  removeImage: (imageId: string, folder?: string) => boolean;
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
  brainFor?: (face: FaceLink) => Brain;
  takeUtterance?: (utterance: MicrophoneUtterance) => boolean;
  takeBack?: () => boolean;
  scriptedVoice?: boolean;
  openInClaudeCode?: () => Promise<{ opened: { inVsCode: boolean } }>;
  voiceCatalog?: VoiceCatalog;
  projectVoices?: ProjectVoices;
  windowMemory?: WindowMemory;
  attachmentsDirectory?: string;
}

const OWNER_ONLY_DIRECTORY = 0o700;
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

interface HostState {
  native: NativeVoice | null;
  stopped: boolean;
  startedTimes: number;
  windowStatus: AssistantWindowStatus;
  voiceProblem: VoiceProblem | null;
  nativeWindow: NativeWindowState | null;
  menuSent: string;
  windowFolders: readonly string[];
  voiceCatalog: VoiceCatalog | null;
  wakeDiagnostics: WakeDiagnostics | null;
  activeAssistant: FolderAssistant | null;
  projectVoice: ProjectVoice | null;
  stopWatching: () => void;
  stopListening: () => void;
  stopFollowingWindow: () => void;
  stopFollowingDevices: () => void;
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
  baseSettings: () => AssistantSettings;
  settings: () => AssistantSettings;
  listAssistants: () => FolderAssistant[];
}

interface HostParts extends HostBasics {
  faces: WindowFaces;
  attachments: FaceAttachments;
  readonly runtime: AssistantRuntime;
  everyRuntime: (act: (runtime: AssistantRuntime) => void) => void;
  warn: (what: string) => (error: unknown) => void;
}

function initialHostState(options: AssistantHostOptions, scripted: boolean): HostState {
  return {
    native: null,
    stopped: false,
    startedTimes: 0,
    windowStatus: NO_WINDOW,
    voiceProblem: null,
    nativeWindow: null,
    menuSent: '',
    windowFolders: [],
    voiceCatalog: options.voiceCatalog ?? (scripted ? createScriptedVoiceCatalog() : null),
    wakeDiagnostics: null,
    activeAssistant: null,
    projectVoice: null,
    stopWatching: () => undefined,
    stopListening: () => undefined,
    stopFollowingWindow: () => undefined,
    stopFollowingDevices: () => undefined,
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
  const baseSettings = () =>
    settingsWithIdentity(assistantSettingsOf(manager.snapshot().settings), persona.identity());
  const settings = () => settingsWithProjectVoice(baseSettings(), state.projectVoice);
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
    baseSettings,
    settings,
    listAssistants: () =>
      folderAssistants({
        projectsFolder: projectsFolder(),
        rootName: settings().name,
        projects: manager.knownProjects(),
      }),
  };
}

function faceBrains(basics: HostBasics): (link: FaceLink) => Brain | null {
  const { options, clock } = basics;
  if (options.brainFor !== undefined) return options.brainFor;
  const shared = basics.scripted ? createScriptedBrain({ clock }) : (options.brain ?? null);
  if (shared === null) return () => null;
  const routing = createBrainRouting(shared);
  return (link) => routing.brainFor(link);
}

interface HostFacesParts {
  faceSettings: (link: FaceLink) => AssistantSettings;
  attachments: FaceAttachments;
  conversationOf: (link: FaceLink) => ProjectConversation | null;
}

function scriptedTyping(
  basics: HostBasics,
  {
    brainFor,
    conversationOf,
  }: Pick<HostFacesParts, 'conversationOf'> & {
    brainFor: (link: FaceLink) => Brain | null;
  },
): (link: FaceLink) => Brain | null {
  const service = basics.scriptedService;
  if (service === null) return brainFor;
  return (link) => {
    const brain = brainFor(link);
    if (brain === null) return null;
    return typingIntoScriptedSessions(brain, {
      conversation: () => conversationOf(link),
      requestCommand: (command) => {
        service.requestCommand(command);
      },
    });
  };
}

function createHostFaces(
  basics: HostBasics,
  { faceSettings, attachments, conversationOf }: HostFacesParts,
) {
  const brainFor = attachments.brainFor(
    scriptedTyping(basics, { brainFor: faceBrains(basics), conversationOf }),
  );
  return createWindowFaces({
    voice: basics.voice ?? basics.deferred?.pipeline ?? null,
    createRuntime: (parts) => createFaceRuntime(basics, { ...parts, brainFor, faceSettings }),
  });
}

function showsOnAFace(link: Pick<FaceLink, 'folder' | 'front'>): boolean {
  return link.folder() !== null || link.front();
}

interface FaceRuntimeOptions extends FaceRuntimeParts {
  brainFor: (link: FaceLink) => Brain | null;
  faceSettings: (link: FaceLink) => AssistantSettings;
}

function createFaceRuntime(basics: HostBasics, parts: FaceRuntimeOptions): AssistantRuntime {
  const { options, clock, persona, levels } = basics;
  const { manager } = options;
  const { link } = parts;
  const runtime = createAssistantRuntime({
    assistantId: ROOT_ASSISTANT_ID,
    voice: parts.voice,
    brain: parts.brainFor(link),
    ownsMicrophone: parts.ownsMicrophone,
    ...(options.takeUtterance ? { takeUtterance: options.takeUtterance } : {}),
    settings: () => parts.faceSettings(link),
    persona: () => persona.current(),
    clock,
    newId: options.newId,
    onStatus: (status) => {
      if (!showsOnAFace(link)) return;
      manager.recordAssistantStatus(status, link.folder());
    },
    onCaption: (caption) => {
      if (!showsOnAFace(link)) return;
      manager.recordAssistantCaption(caption, link.folder());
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
  if (basics.state.windowStatus !== NO_WINDOW) runtime.setWindow(basics.state.windowStatus);
  if (basics.state.voiceProblem !== null) runtime.setVoiceProblem(basics.state.voiceProblem);
  return runtime;
}

function followHandOver(runtime: AssistantRuntime, event: EventEnvelope): void {
  if (event.type === 'assistant.handed_over') runtime.setHandedOver(event.payload.terminalId);
  if (event.type === 'assistant.taken_back') runtime.setHandedOver(null);
  if (event.type === 'assistant.terminal_seen') {
    runtime.setTerminalPermissionMode(event.payload.permissionMode);
  }
}

function setWindow({ state, everyRuntime }: HostParts, next: AssistantWindowStatus): void {
  state.windowStatus = next;
  everyRuntime((runtime) => {
    runtime.setWindow(next);
  });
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
    inputDeviceId: current.inputDevice?.id ?? null,
    outputDeviceId: current.outputDevice?.id ?? null,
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

function projectFolderOf(
  { projectsFolder, listAssistants }: HostBasics,
  folder: string | null,
): string | null {
  if (folder === null || sameFolder(folder, projectsFolder())) return null;
  const assistant = assistantOfWindow(listAssistants(), {
    workspaceFolders: [folder],
    rootId: ROOT_ASSISTANT_ID,
  });
  return assistant?.id === ROOT_ASSISTANT_ID ? folder : null;
}

function projectVoiceOf(basics: HostBasics, folder: string | null): ProjectVoice | null {
  const project = projectFolderOf(basics, folder);
  if (project === null) return null;
  const voice = basics.options.projectVoices?.voiceOf(project) ?? null;
  return voice === null ? null : { folder: project, voice };
}

function sameProjectVoice(left: ProjectVoice | null, right: ProjectVoice | null): boolean {
  return left?.folder === right?.folder && left?.voice === right?.voice;
}

function recordProjectVoice(
  { options }: HostBasics,
  { projectVoice, folder }: { projectVoice: ProjectVoice | null; folder: string | null },
): void {
  const view = assistantViewOf(options.manager.snapshot());
  const shown = folder === null ? view.projectVoice : (view.windows[folder]?.projectVoice ?? null);
  const known = folder === null || view.windows[folder] !== undefined;
  if (known && sameProjectVoice(shown, projectVoice)) return;
  options.manager.recordAssistantEvent({
    type: 'assistant.project_voice_changed',
    payload: { projectVoice, ...(folder === null ? {} : { folder }) },
  });
}

function refreshFaceVoice(parts: HostParts, face: WindowFace): void {
  const next = projectVoiceOf(parts, face.folder);
  const changed = !sameProjectVoice(face.projectVoice, next);
  face.projectVoice = next;
  recordProjectVoice(parts, { projectVoice: next, folder: face.folder });
  if (changed) face.runtime.settingsChanged();
}

function facesShown(faces: WindowFaces): WindowFace[] {
  return faces.all().filter((face) => face.folder !== null || face === faces.front());
}

function refreshProjectVoice(parts: HostParts): void {
  const { state, faces } = parts;
  for (const face of facesShown(faces)) refreshFaceVoice(parts, face);
  const next = faces.front().projectVoice;
  const changed = !sameProjectVoice(state.projectVoice, next);
  state.projectVoice = next;
  if (!changed) return;
  state.native?.settingsChanged();
  sendMenu(parts, state.nativeWindow);
}

function saveProjectVoiceOf(parts: HostParts, voice: string): boolean {
  const folder = projectFolderOf(parts, parts.faces.front().folder);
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
  const { persona, everyRuntime, state } = parts;
  if (Object.keys(patch).length === 0) return persona.reload();
  persona.reload();
  const file = persona.path();
  writeFileSync(file, withFrontMatter(readFileSync(file, 'utf8'), frontMatterOf(patch)));
  const view = persona.reload();
  everyRuntime((runtime) => {
    runtime.settingsChanged();
  });
  state.native?.settingsChanged();
  sendMenu(parts, state.nativeWindow);
  return view;
}

function changePersonaOf({ persona, everyRuntime }: HostParts, change: PersonaChange): PersonaView {
  persona.reload();
  const file = persona.path();
  const traits = Object.fromEntries(
    Object.entries(change.traits ?? {}).map(([trait, value]) => [trait, String(value)]),
  );
  const withTraits = withFrontMatter(readFileSync(file, 'utf8'), traits);
  writeFileSync(file, change.text === undefined ? withTraits : withBody(withTraits, change.text));
  const view = persona.reload();
  everyRuntime((runtime) => {
    runtime.settingsChanged();
  });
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
      parts.options.windowMemory?.keep(event.state.visible);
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
  state.stopFollowingDevices = followAudioDevices(parts.options.manager, running);
  state.voiceProblem = null;
  parts.everyRuntime((runtime) => {
    runtime.setVoiceProblem(null);
  });
  setWindow(parts, { ...state.windowStatus, available: true });
  if (parts.options.windowMemory?.shown() === true) {
    void showNativeWindow(parts, { voiceRunning: running, visible: true, shown: {} }).catch(
      warn('window'),
    );
  }
}

async function startNativeVoice(
  parts: HostParts,
  start: NonNullable<AssistantHostOptions['startVoice']>,
): Promise<void> {
  const setVoiceProblem = (problem: VoiceProblem | null) => {
    parts.state.voiceProblem = problem;
    parts.everyRuntime((runtime) => {
      runtime.setVoiceProblem(problem);
    });
  };
  const startedAs = parts.state.startedTimes;
  setVoiceProblem('voice_starting');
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
    setVoiceProblem(voiceProblemOf(started.reason));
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

const SIMULATED_TERMINAL_SESSION = 'simulated-terminal-session';

function simulateTerminalWait(
  parts: HostParts,
  body: Extract<SimulateBody, { kind: 'terminal_wait' }>,
): void {
  const attached = parts.runtime.status().projectConversation;
  const conversation: ProjectConversation = attached ?? {
    folder: parts.projectsFolder(),
    sessionId: SIMULATED_TERMINAL_SESSION,
    terminalId: null,
    origin: 'running',
    title: null,
    canType: true,
  };
  const before = conversation.waitingFor ?? null;
  const ends = body.waitingFor === null && before !== null;
  if (
    body.waitingFor === null &&
    body.outcome === undefined &&
    attached?.sessionId === SIMULATED_TERMINAL_SESSION
  ) {
    parts.runtime.setProjectConversation(null);
    return;
  }
  parts.runtime.setProjectConversation({
    ...conversation,
    waitingInTerminal: body.waitingFor !== null,
    waitingFor: body.waitingFor,
    waitEnded: ends
      ? { kind: before, outcome: body.outcome ?? 'left', at: new Date().toISOString() }
      : (conversation.waitEnded ?? null),
  });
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
          seen: false,
        });
        return { heard: true };
      case 'pending_request':
        parts.runtime.holdRequest(body.text);
        return { heard: true };
      case 'terminal_wait':
        simulateTerminalWait(parts, body);
        return { heard: true };
      case 'audio_devices':
        recordAudioDevices(parts.options.manager, body.audioDevices);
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

function windowAssistantOf(parts: HostParts, folders: readonly string[]): FolderAssistant | null {
  bringFaceToFront(parts, folders[0] ?? parts.projectsFolder());
  const found = adoptWindowAssistant(parts, folders);
  refreshProjectVoice(parts);
  return found;
}

function bringFaceToFront(parts: HostParts, folder: string): void {
  const { faces, options, state } = parts;
  const { face, moved } = faces.bringToFront(folder);
  if (!moved) return;
  void state.native?.moveWindowToPerson().catch(parts.warn('window'));
  options.manager.recordAssistantStatus(face.runtime.status(), face.folder);
  options.manager.recordAssistantEvent({
    type: 'assistant.front_window_changed',
    payload: { folder: face.folder },
  });
}

function placeWindowFaceOf(parts: HostParts, folder: string): void {
  const face = parts.faces.placeBehind(folder);
  parts.options.manager.recordAssistantStatus(face.runtime.status(), face.folder);
  refreshProjectVoice(parts);
}

function adoptWindowAssistant(
  parts: HostParts,
  folders: readonly string[],
): FolderAssistant | null {
  const { state } = parts;
  state.windowFolders = folders;
  const found = assistantOfWindow(parts.listAssistants(), {
    workspaceFolders: folders,
    rootId: ROOT_ASSISTANT_ID,
  });
  if (found !== null) state.activeAssistant = found;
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
    parts.everyRuntime((runtime) => {
      runtime.settingsChanged();
    });
    parts.state.native?.settingsChanged();
    sendMenu(parts, parts.state.nativeWindow);
  });
}

function startHost(parts: HostParts): void {
  const { options, everyRuntime, state } = parts;
  state.stopped = false;
  state.startedTimes += 1;
  watchPersona(parts);
  state.stopListening = options.store.subscribe((event) => {
    if (
      event.type === 'assistant.handed_over' ||
      event.type === 'assistant.taken_back' ||
      event.type === 'assistant.terminal_seen'
    ) {
      everyRuntime((runtime) => {
        followHandOver(runtime, event);
      });
      return;
    }
    if (event.type === 'workspace.settings_changed') followSettings(parts);
  });
  if (state.startedTimes === 1) {
    options.manager.recordAssistantEvent({
      type: 'assistant.front_window_changed',
      payload: { folder: null },
    });
  }
  parts.faces.start();
  refreshProjectVoice(parts);
  const lastHandOver = options.store
    .readStream(ASSISTANT_STREAM, 0)
    .filter(
      (event) => event.type === 'assistant.handed_over' || event.type === 'assistant.taken_back',
    )
    .at(-1);
  if (lastHandOver !== undefined) {
    everyRuntime((runtime) => {
      followHandOver(runtime, lastHandOver);
    });
  }
  everyRuntime((runtime) => {
    runtime.setWindow(state.windowStatus);
  });
  if (parts.deferred !== null && options.startVoice !== undefined) {
    void startNativeVoice(parts, options.startVoice);
  }
}

function forgetVoice({ state, options, deferred }: HostParts): void {
  const voiceStarted = state.native !== null;
  state.stopFollowingDevices();
  state.stopFollowingDevices = () => undefined;
  if (voiceStarted) recordAudioDevices(options.manager, null);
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
  parts.faces.stop();
  parts.attachments.clear();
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
  if (state.native === null) setWindow(parts, { ...state.windowStatus, visible, seen: visible });
  else {
    void showNativeWindow(parts, { voiceRunning: state.native, visible, shown }).catch(
      parts.warn('window'),
    );
  }
  return visible ? 'shown' : 'hidden';
}

function faceOfLink(faces: WindowFaces, link: FaceLink): WindowFace | undefined {
  return faces.all().find((face) => face.id === link.id);
}

function createHostParts(options: AssistantHostOptions): HostParts {
  const basics = createHostBasics(options);
  const warn = (what: string) => (error: unknown) => {
    basics.log(`The assistant voice could not do ${what}: ${String(error)}`);
  };
  const attachments = createFaceAttachments({
    directory: options.attachmentsDirectory ?? null,
    newId: options.newId,
    after: basics.clock.after,
    manager: options.manager,
    faces: () => faces,
  });
  const faces: WindowFaces = createHostFaces(basics, {
    faceSettings: (link) =>
      settingsWithProjectVoice(
        basics.baseSettings(),
        faceOfLink(faces, link)?.projectVoice ?? null,
      ),
    attachments,
    conversationOf: (link) => faceOfLink(faces, link)?.runtime.status().projectConversation ?? null,
  });
  return {
    ...basics,
    faces,
    attachments,
    get runtime() {
      return faces.front().runtime;
    },
    everyRuntime: (act) => {
      for (const face of faces.all()) act(face.runtime);
    },
    warn,
  };
}

function faceRuntime(faces: WindowFaces, folder: string | undefined): AssistantRuntime | null {
  if (folder === undefined) return faces.front().runtime;
  return faces.find(folder)?.runtime ?? null;
}

function conversationFace(
  faces: WindowFaces,
  conversation: ProjectConversation | null,
): AssistantRuntime {
  const of = conversation === null ? null : faces.find(conversation.folder);
  return (of ?? faces.front()).runtime;
}

function voiceMethods(parts: HostParts) {
  const { state, faces, settings } = parts;
  return {
    voices: () => state.voiceCatalog?.list() ?? null,
    voiceRefusal: (voiceId: string) => voiceRefusal(state.voiceCatalog?.list() ?? [], voiceId),
    voice: () => settings().voice,
    voiceOfFolder: (folder: string | null) =>
      projectVoiceOf(parts, folder)?.voice ?? parts.baseSettings().voice,
    pendingRequests: {
      act: (...[action, folder]: Parameters<PendingRequestPort['act']>) =>
        faceRuntime(faces, folder)?.settlePendingRequest(action) === true
          ? ('done' as const)
          : ('none' as const),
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

function runtimeMethods(parts: HostParts) {
  const { faces, options, everyRuntime } = parts;
  const front = () => faces.front().runtime;
  return {
    talk: (action: TalkAction) => front().talk(action),
    announce: (text: string, voice?: string) => front().announce(text, voice),
    dictate: (action: TalkAction, sessionId: string) =>
      front().dictate(action, {
        sessionId,
        glossary: dictationGlossary(options.manager.snapshot(), sessionId),
      }),
    setProjectConversation: (conversation: ProjectConversation | null) => {
      conversationFace(faces, conversation).setProjectConversation(conversation);
    },
    setFolderConversation: (folder: string, conversation: ProjectConversation | null) => {
      faces.find(folder)?.runtime.setProjectConversation(conversation);
    },
    handOver: (terminalId: string | null) => {
      everyRuntime((runtime) => {
        runtime.setHandedOver(terminalId);
      });
    },
    setMuted: (muted: boolean) => {
      front().setMuted(muted);
      return front().status();
    },
    stopSpeaking: (folder?: string) => {
      faceRuntime(faces, folder)?.stopSpeaking();
    },
    interruptRootTurn: (folder?: string) => {
      faceRuntime(faces, folder)?.interruptRootTurn();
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
  const { state, faces, settings } = parts;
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
    windowAssistant: (folders) => windowAssistantOf(parts, folders),
    placeWindowFace: (folder) => {
      placeWindowFaceOf(parts, folder);
    },
    assistants: parts.listAssistants,
    scriptedProjects: parts.scripted
      ? createScriptedProjectConversations((conversation) => {
          conversationFace(faces, conversation).setProjectConversation(conversation);
        })
      : null,
    conversations: () =>
      conversationsOf(options.store.readStream(ASSISTANT_STREAM, 0), conversationFolder(parts)),
    chooseConversation: (sessionId) => chooseConversationOf(parts, sessionId),
    saveProjectVoice: (voice) => saveProjectVoiceOf(parts, voice),
    attachImage: (bytes, folder) => parts.attachments.attach(bytes, folder),
    removeImage: (imageId, folder) => parts.attachments.remove(imageId, folder),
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
