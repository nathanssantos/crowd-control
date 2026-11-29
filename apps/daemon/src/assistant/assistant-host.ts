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
  withFrontMatter,
  type AnnounceOutcome,
  type WriteOutcome,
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
  type AssistantSettingsPatch,
  type AssistantStatus,
  type AssistantWindowStatus,
  assistantSettingsOf,
  FALLBACK_ASSISTANT_MODELS,
  NO_WINDOW,
  settingsWithIdentity,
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
  createScriptedPendingRequests,
  type ScriptedPendingRequests,
} from './scripted-pending-requests.ts';
import {
  createScriptedVoiceCatalog,
  type VoiceCatalog,
  type VoiceInstallOutcome,
} from './voice-catalog.ts';
import { dictationGlossary, generalGlossary } from './glossary.ts';
import { createPipelineVoiceCatalog, voiceRefusal } from './pipeline-voice-catalog.ts';
import { createLevelsBroadcast, type LevelsBroadcast } from './levels-broadcast.ts';
import { folderAssistants } from './folder-assistants.ts';
import { createPersonaFile, type PersonaFile } from './persona-file.ts';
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

export type WindowOutcome = 'shown' | 'hidden' | 'unavailable';
export type ChooseConversationOutcome = 'chosen' | 'handed_over' | 'unknown';

export interface AssistantHost {
  mode: AssistantMode;
  snapshot: () => AssistantSnapshot;
  talk: (action: TalkAction) => TalkOutcome;
  dictate: (action: TalkAction, sessionId: string) => TalkOutcome;
  announce: (text: string, voice?: string) => AnnounceOutcome;
  write: (text: string) => WriteOutcome;
  showWindow: (
    visible: boolean,
    shown?: { format?: 'widget' | 'window'; action?: WindowAction },
  ) => WindowOutcome;
  handOver: (terminalId: string | null) => void;
  setProjectConversation: (conversation: ProjectConversation | null) => void;
  setPendingRequest: (pending: AssistantStatus['pendingRequest']) => void;
  home: () => string;
  setMuted: (muted: boolean) => AssistantStatus;
  stopSpeaking: () => void;
  simulate: ((body: SimulateBody) => SimulatedAnswer) | null;
  scriptedService: ScriptedService | null;
  persona: () => PersonaView;
  personaForTurn: () => PersonaForTurn;
  restorePersona: () => RestoredPersona;
  changeIdentity: (patch: IdentityPatch) => PersonaView;
  assistants: () => FolderAssistant[];
  windowAssistant: (folders: readonly string[], windowId: string | null) => FolderAssistant | null;
  windowFolder: () => string | null;
  conversations: () => AssistantConversations;
  voices: () => readonly AssistantVoice[] | null;
  voiceRefusal: (voiceId: string) => string | null;
  voice: () => string;
  scriptedProjects: ProjectConversationChoice | null;
  scriptedPendingRequests: PendingRequestPort | null;
  installVoice: (voiceId: string) => Promise<VoiceInstallOutcome | null>;
  chooseConversation: (sessionId: string | null) => ChooseConversationOutcome;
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

export function createAssistantHost(options: AssistantHostOptions): AssistantHost {
  const { manager, newId, now } = options;
  const clock = options.clock ?? timerClock(now);
  const stored = () => assistantSettingsOf(manager.snapshot().settings);
  const levels = options.levels ?? createLevelsBroadcast();
  const scripted = options.mode === 'scripted';
  const voice: ScriptedVoice | null =
    scripted || options.scriptedVoice === true ? createScriptedVoice({ clock, newId }) : null;
  const scriptedService = scripted ? createScriptedService({ manager, newId, now }) : null;
  const scriptedPendingRequests: ScriptedPendingRequests | null = scripted
    ? createScriptedPendingRequests({
        clock,
        newId,
        delayMs: () => settings().projectRequestDelayMs,
        show: (pending) => {
          runtime.setPendingRequest(pending);
        },
        send: (text) => {
          runtime.write(text);
        },
        drop: (text) => {
          manager.recordAssistantCaption({
            id: newId(),
            assistantId: runtime.status().assistantId,
            role: 'person',
            text,
            at: now().toISOString(),
            voiced: 0,
            cut: false,
            outcome: 'canceled',
          });
        },
      })
    : null;
  let voiceCatalog: VoiceCatalog | null =
    options.voiceCatalog ?? (scripted ? createScriptedVoiceCatalog() : null);
  const deferred = voice === null && options.startVoice !== undefined ? deferredVoice() : null;
  const log = options.log ?? ((message: string) => process.stderr.write(`${message}\n`));
  let native: NativeVoice | null = null;
  let stopped = false;
  let windowStatus: AssistantWindowStatus = NO_WINDOW;
  let nativeWindow: NativeWindowState | null = null;
  let menuSent = '';
  let windowFolders: readonly string[] = [];
  const home = () => {
    const workspaceSettings = manager.snapshot().settings;
    const folder = assistantHomeOf({
      chosenHome: options.fixedHome ?? assistantSettingsOf(workspaceSettings).home,
      projectsFolder: workspaceSettings.projectsFolder ?? options.browseRoot,
    });
    mkdirSync(folder, { recursive: true, mode: OWNER_ONLY_DIRECTORY });
    return folder;
  };
  const projectsFolder = () => manager.snapshot().settings.projectsFolder ?? options.browseRoot;
  const persona: PersonaFile = createPersonaFile({
    folder: projectsFolder,
    settings: stored,
    now,
    onLoaded: (view) => {
      manager.recordPersona(view);
    },
    ...(options.defaultPersona === undefined ? {} : { defaultSource: options.defaultPersona }),
  });
  const settings = () => settingsWithIdentity(stored(), persona.identity());
  const listAssistants = () =>
    folderAssistants({
      projectsFolder: projectsFolder(),
      rootName: settings().name,
      projects: manager.knownProjects(),
    });
  let activeAssistant: FolderAssistant | null = null;
  let changeWaiting: {
    from: FolderAssistant;
    to: FolderAssistant;
    windowId: string | null;
  } | null = null;
  function announceChange() {
    if (changeWaiting === null) return;
    const change = changeWaiting;
    changeWaiting = null;
    manager.recordAssistantEvent({ type: 'assistant.window_assistant_changed', payload: change });
  }
  const runtime: AssistantRuntime = createAssistantRuntime({
    voice: voice ?? deferred?.pipeline ?? null,
    brain: scripted ? createScriptedBrain({ clock }) : (options.brain ?? null),
    ...(options.takeUtterance ? { takeUtterance: options.takeUtterance } : {}),
    settings,
    persona: () => persona.current(),
    clock,
    newId,
    onStatus: (status) => {
      manager.recordAssistantStatus(status);
      if (!MID_TURN.has(status.state)) announceChange();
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

  const followHandOver = (event: EventEnvelope) => {
    if (event.type === 'assistant.handed_over') runtime.setHandedOver(event.payload.terminalId);
    if (event.type === 'assistant.taken_back') runtime.setHandedOver(null);
    if (event.type === 'assistant.terminal_seen') {
      runtime.setTerminalPermissionMode(event.payload.permissionMode);
    }
  };

  const setWindow = (next: AssistantWindowStatus) => {
    windowStatus = next;
    runtime.setWindow(next);
  };

  const pipelineSettings = (): PipelineSettings => {
    const current = settings();
    const dictatingFor = runtime.status().dictatingFor;
    const workspace = manager.snapshot();
    return {
      name: current.name,
      wakePhrases: current.wakePhrases,
      voice: current.voice,
      endOfSpeechMs: current.endOfSpeechMs,
      glossary:
        dictatingFor === null
          ? generalGlossary(workspace)
          : dictationGlossary(workspace, dictatingFor),
    };
  };

  function changeIdentity(patch: IdentityPatch): PersonaView {
    persona.reload();
    const file = persona.path();
    writeFileSync(file, withFrontMatter(readFileSync(file, 'utf8'), frontMatterOf(patch)));
    const view = persona.reload();
    runtime.settingsChanged();
    native?.settingsChanged();
    sendMenu(nativeWindow);
    return view;
  }

  const menuChoices = () => ({
    models: FALLBACK_ASSISTANT_MODELS,
    model: settings().model,
    effort: settings().effort,
    handedOver: runtime.status().handedOverTo !== null,
    voices: voiceCatalog?.list() ?? [],
    voice: settings().voice,
  });

  const sendMenu = (state: NativeWindowState | null) => {
    if (native === null) return;
    const signature = state === null ? '' : menuSignature(state, menuChoices());
    if (state !== null && signature === menuSent) return;
    menuSent = signature;
    void native.setWindowMenu(windowMenu(state, menuChoices())).catch(warn('window menu'));
  };

  const chooseFromMenu = (id: string) => {
    if (id === OPEN_IN_CLAUDE_CODE_MENU_ID) {
      const showTheCommand = () => {
        if (native === null) return;
        void showNativeWindow(native, true, {
          format: 'window',
          action: 'open_in_claude_code',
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
      return;
    }
    if (id === TAKE_BACK_MENU_ID) {
      options.takeBack?.();
      return;
    }
    const chosen = chosenFromMenu(id);
    if (chosen === null) return;
    if ('model' in chosen && persona.identity().model !== undefined) {
      changeIdentity({ model: chosen.model });
      return;
    }
    if ('voice' in chosen && persona.identity().voice !== undefined) {
      changeIdentity({ voice: chosen.voice });
      return;
    }
    manager.updateSettings({ assistant: chosen as AssistantSettingsPatch });
  };

  const followWindow = (voiceRunning: NativeVoice) =>
    voiceRunning.listenWindow((event) => {
      if (event.kind === 'changed') {
        nativeWindow = event.state;
        setWindow(windowStatusOf(event.state));
        sendMenu(event.state);
      } else if (event.kind === 'menu_selected') {
        chooseFromMenu(event.id);
      }
    });

  const showNativeWindow = async (
    voiceRunning: NativeVoice,
    visible: boolean,
    shown: { format?: 'widget' | 'window'; action?: WindowAction } = {},
  ) => {
    if (!visible) {
      await voiceRunning.hideWindow();
      return;
    }
    const address = options.faceAddress?.();
    if (address === undefined) return;
    const url = new URL(address.url);
    if (shown.action !== undefined) url.searchParams.set(WINDOW_ACTION_PARAMETER, shown.action);
    await voiceRunning.showWindow({
      url: url.toString(),
      token: address.token,
      ...(shown.format === undefined ? {} : { mode: shown.format }),
    });
    if (nativeWindow === null) await voiceRunning.setWindowInteractive(true);
    menuSent = '';
    sendMenu(nativeWindow);
  };

  function warn(what: string) {
    return (error: unknown) => {
      log(`The assistant voice could not do ${what}: ${String(error)}`);
    };
  }

  const startNativeVoice = async (start: NonNullable<AssistantHostOptions['startVoice']>) => {
    runtime.setVoiceProblem('voice_starting');
    const started = await start(pipelineSettings).catch((error: unknown): NativeVoiceStart => ({
      available: false,
      reason: 'start_failed',
      detail: String(error),
    }));
    if (!started.available) {
      deferred?.drop();
      log(`The assistant voice is unavailable (${started.reason}): ${started.detail}`);
      runtime.setVoiceProblem(voiceProblemOf(started.reason));
      return;
    }
    if (stopped) {
      await started.voice.stop();
      return;
    }
    native = started.voice;
    if (voiceCatalog === null) {
      const catalog = createPipelineVoiceCatalog(started.voice, () => {
        if (nativeWindow !== null) sendMenu(nativeWindow);
      });
      voiceCatalog = catalog;
      void catalog.refresh().catch(warn('voices'));
    }
    deferred?.attach(started.voice);
    stopFollowingWindow = followWindow(started.voice);
    runtime.setVoiceProblem(null);
    setWindow({ ...windowStatus, available: true });
  };

  const proposed = (body: Extract<SimulateBody, { kind: 'propose' }>): SimulatedAnswer => {
    const at = now();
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
    manager.recordAssistantEvent({ type: 'assistant.gate.proposed', payload: { item } });
    return { heard: true };
  };

  const simulate =
    (scriptedVoice: ScriptedVoice) =>
    (body: SimulateBody): SimulatedAnswer => {
      if (isVoiceSimulation(body)) return scriptedVoice.simulate(body);
      switch (body.kind) {
        case 'propose':
          return proposed(body);
        case 'hand_over':
          manager.recordAssistantEvent(
            body.terminalId === null
              ? {
                  type: 'assistant.taken_back',
                  payload: { sessionId: SIMULATED_SESSION, reason: 'asked' },
                }
              : {
                  type: 'assistant.handed_over',
                  payload: { terminalId: body.terminalId, sessionId: SIMULATED_SESSION },
                },
          );
          return { heard: true };
        case 'command':
          scriptedService?.requestCommand(body.command);
          return { heard: true };
        case 'helper':
          setWindow({ ...windowStatus, available: body.installed, visible: false });
          return { heard: true };
        case 'pending_request':
          scriptedPendingRequests?.hold(body.text);
          return { heard: true };
      }
    };
  let stopWatching: () => void = () => undefined;
  let stopListening: () => void = () => undefined;
  let stopFollowingWindow: () => void = () => undefined;
  let watchedPath = '';

  const watchPersona = () => {
    if (persona.path() === watchedPath) return;
    stopWatching();
    watchedPath = persona.path();
    stopWatching = persona.watch();
    persona.reload();
  };

  return {
    mode: options.mode,
    snapshot: () => {
      const current = settings();
      return {
        mode: options.mode,
        settings: current,
        wakePhrases: wakePhrasesOf(current),
        view: assistantViewOf(manager.snapshot()),
      };
    },
    talk: (action) => runtime.talk(action),
    announce: (text, voice) => runtime.announce(text, voice),
    write: (text) => runtime.write(text),
    dictate: (action, sessionId) =>
      runtime.dictate(action, {
        sessionId,
        glossary: dictationGlossary(manager.snapshot(), sessionId),
      }),
    showWindow: (visible, shown = {}) => {
      if (!windowStatus.available) return 'unavailable';
      if (native === null) setWindow({ ...windowStatus, visible });
      else void showNativeWindow(native, visible, shown).catch(warn('window'));
      return visible ? 'shown' : 'hidden';
    },
    setProjectConversation: (conversation) => {
      runtime.setProjectConversation(conversation);
    },
    setPendingRequest: (pending) => {
      runtime.setPendingRequest(pending);
    },
    handOver: (terminalId) => {
      runtime.setHandedOver(terminalId);
    },
    home,
    setMuted: (muted) => {
      runtime.setMuted(muted);
      return runtime.status();
    },
    stopSpeaking: () => {
      runtime.stopSpeaking();
    },
    simulate: voice === null ? null : simulate(voice),
    scriptedService,
    persona: () => persona.reload(),
    personaForTurn: () => persona.current(),
    restorePersona: () => persona.restore(),
    changeIdentity,
    windowFolder: () => windowFolders[0] ?? null,
    windowAssistant: (folders, windowId) => {
      windowFolders = folders;
      const found = assistantOfWindow(listAssistants(), {
        workspaceFolders: folders,
        rootId: ROOT_ASSISTANT_ID,
      });
      if (found === null) return null;
      const before = activeAssistant;
      activeAssistant = found;
      if (before === null || before.id === found.id) return found;
      changeWaiting = { from: changeWaiting?.from ?? before, to: found, windowId };
      if (changeWaiting.from.id === found.id) changeWaiting = null;
      else if (!MID_TURN.has(runtime.status().state)) announceChange();
      return found;
    },
    assistants: listAssistants,
    voices: () => voiceCatalog?.list() ?? null,
    voiceRefusal: (voiceId) => voiceRefusal(voiceCatalog?.list() ?? [], voiceId),
    voice: () => settings().voice,
    scriptedPendingRequests,
    scriptedProjects: scripted
      ? createScriptedProjectConversations((conversation) => {
          runtime.setProjectConversation(conversation);
        })
      : null,
    installVoice: async (voiceId) => {
      if (voiceCatalog === null) return null;
      const outcome = await voiceCatalog.install(voiceId);
      menuSent = '';
      sendMenu(nativeWindow);
      return outcome;
    },
    conversations: () =>
      conversationsOf(
        options.store.readStream(ASSISTANT_STREAM, 0),
        activeAssistant?.folder ?? home(),
      ),
    chooseConversation: (sessionId) => {
      if (runtime.status().handedOverTo !== null) return 'handed_over';
      const folder = activeAssistant?.folder ?? home();
      const known = conversationsOf(options.store.readStream(ASSISTANT_STREAM, 0), folder);
      if (sessionId !== null && !known.conversations.some((each) => each.sessionId === sessionId)) {
        return 'unknown';
      }
      manager.recordAssistantEvent({
        type: 'assistant.conversation_chosen',
        payload: { folder, sessionId },
      });
      return 'chosen';
    },
    levels,
    start: () => {
      watchPersona();
      stopListening = options.store.subscribe((event) => {
        if (
          event.type === 'assistant.handed_over' ||
          event.type === 'assistant.taken_back' ||
          event.type === 'assistant.terminal_seen'
        ) {
          followHandOver(event);
          return;
        }
        if (event.type !== 'workspace.settings_changed') return;
        queueMicrotask(() => {
          watchPersona();
          runtime.settingsChanged();
          native?.settingsChanged();
          sendMenu(nativeWindow);
        });
      });
      runtime.start();
      const lastHandOver = options.store
        .readStream(ASSISTANT_STREAM, 0)
        .filter(
          (event) =>
            event.type === 'assistant.handed_over' || event.type === 'assistant.taken_back',
        )
        .at(-1);
      if (lastHandOver !== undefined) followHandOver(lastHandOver);
      runtime.setWindow(windowStatus);
      if (deferred !== null && options.startVoice !== undefined) {
        void startNativeVoice(options.startVoice);
      }
    },
    stop: async () => {
      stopped = true;
      stopListening();
      stopWatching();
      stopFollowingWindow();
      runtime.dispose();
      const running = native;
      native = null;
      await running?.stop().catch(warn('stop'));
    },
  };
}

function isVoiceSimulation(body: SimulateBody): body is VoiceSimulation {
  return (VOICE_SIMULATIONS as readonly string[]).includes(body.kind);
}
