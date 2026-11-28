import {
  type AssistantRuntime,
  type Brain,
  type MicrophoneUtterance,
  createAssistantRuntime,
  createScriptedBrain,
  createScriptedVoice,
  type RuntimeClock,
  type ScriptedVoice,
  type TalkOutcome,
  VOICE_SIMULATIONS,
  type VoiceSimulation,
} from '@crowd-control/assistant-runtime';
import { assistantViewOf } from '@crowd-control/core';
import {
  type AssistantMode,
  type AssistantSnapshot,
  type AssistantStatus,
  assistantSettingsOf,
  type PersonaView,
  type RestoredPersona,
  type SimulateBody,
  type SimulatedAnswer,
  ITEM_LIFE_MS,
  type ProposalItem,
  type TalkAction,
  wakePhrasesOf,
} from '@crowd-control/protocol';
import type { EventStore } from '../event-store.ts';
import type { WorkspaceManager } from '../workspace-manager.ts';
import { assistantHomeOf, ensureAssistantHome } from './assistant-home.ts';
import { dictationGlossary } from './glossary.ts';
import { createLevelsBroadcast, type LevelsBroadcast } from './levels-broadcast.ts';
import { createPersonaFile, type PersonaFile } from './persona-file.ts';

export interface AssistantWindow {
  available: () => boolean;
  setVisible: (visible: boolean) => void;
}

export type WindowOutcome = 'shown' | 'hidden' | 'unavailable';

export interface AssistantHost {
  mode: AssistantMode;
  snapshot: () => AssistantSnapshot;
  talk: (action: TalkAction) => TalkOutcome;
  dictate: (action: TalkAction, sessionId: string) => TalkOutcome;
  showWindow: (visible: boolean) => WindowOutcome;
  windowChanged: (state: AssistantStatus['window']) => void;
  handOver: (terminalId: string | null) => void;
  home: () => string;
  setMuted: (muted: boolean) => AssistantStatus;
  stopSpeaking: () => void;
  simulate: ((body: SimulateBody) => SimulatedAnswer) | null;
  persona: () => PersonaView;
  restorePersona: () => RestoredPersona;
  levels: Pick<LevelsBroadcast, 'subscribe'>;
  start: () => void;
  stop: () => void;
}

export interface AssistantHostOptions {
  mode: AssistantMode;
  browseRoot: string;
  window?: AssistantWindow;
  manager: WorkspaceManager;
  store: Pick<EventStore, 'subscribe'>;
  newId: () => string;
  now: () => Date;
  clock?: RuntimeClock;
  levels?: LevelsBroadcast;
  defaultPersona?: string;
  brain?: Brain | null;
  takeUtterance?: (utterance: MicrophoneUtterance) => boolean;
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
  const settings = () => assistantSettingsOf(manager.snapshot().settings);
  const levels = options.levels ?? createLevelsBroadcast();
  const scripted = options.mode === 'scripted';
  const voice: ScriptedVoice | null = scripted ? createScriptedVoice({ clock, newId }) : null;
  let helperInstalled = false;
  let windowVisible = false;
  const simulatedWindow: AssistantWindow = {
    available: () => helperInstalled,
    setVisible: (visible) => {
      windowVisible = visible;
    },
  };
  const window = options.window ?? (scripted ? simulatedWindow : null);
  const home = () =>
    ensureAssistantHome(assistantHomeOf(manager.snapshot().settings, options.browseRoot));
  const persona: PersonaFile = createPersonaFile({
    home,
    settings,
    now,
    onLoaded: (view) => {
      manager.recordPersona(view);
    },
    ...(options.defaultPersona === undefined ? {} : { defaultSource: options.defaultPersona }),
  });
  const runtime: AssistantRuntime = createAssistantRuntime({
    voice,
    brain: scripted ? createScriptedBrain({ clock }) : (options.brain ?? null),
    ...(options.takeUtterance ? { takeUtterance: options.takeUtterance } : {}),
    settings,
    persona: () => persona.current(),
    clock,
    newId,
    onStatus: (status) => {
      manager.recordAssistantStatus(status);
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

  const windowState = (): AssistantStatus['window'] => ({
    available: window?.available() ?? false,
    visible: window === simulatedWindow ? windowVisible && helperInstalled : windowVisible,
  });

  const proposed = (body: Extract<SimulateBody, { kind: 'propose' }>): SimulatedAnswer => {
    const at = now();
    const item: ProposalItem = {
      id: newId(),
      toolName: 'simulated',
      gateClass: body.gateClass,
      payload: {},
      payloadDigest: newId(),
      summary: body.summary,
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
    manager.recordGateEvent({ type: 'assistant.gate.proposed', payload: { item } });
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
          runtime.setHandedOver(body.terminalId);
          return { heard: true };
        case 'helper':
          helperInstalled = body.installed;
          runtime.setWindow(windowState());
          return { heard: true };
      }
    };
  let stopWatching: () => void = () => undefined;
  let stopListening: () => void = () => undefined;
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
    dictate: (action, sessionId) =>
      runtime.dictate(action, {
        sessionId,
        glossary: dictationGlossary(manager.snapshot(), sessionId),
      }),
    showWindow: (visible) => {
      if (!window?.available()) return 'unavailable';
      window.setVisible(visible);
      windowVisible = visible;
      runtime.setWindow(windowState());
      return visible ? 'shown' : 'hidden';
    },
    windowChanged: (state) => {
      windowVisible = state.visible;
      runtime.setWindow(state);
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
    persona: () => persona.reload(),
    restorePersona: () => persona.restore(),
    levels,
    start: () => {
      watchPersona();
      stopListening = options.store.subscribe((event) => {
        if (event.type !== 'workspace.settings_changed') return;
        queueMicrotask(() => {
          watchPersona();
          runtime.settingsChanged();
        });
      });
      runtime.start();
      runtime.setWindow(windowState());
    },
    stop: () => {
      stopListening();
      stopWatching();
      runtime.dispose();
    },
  };
}

function isVoiceSimulation(body: SimulateBody): body is VoiceSimulation {
  return (VOICE_SIMULATIONS as readonly string[]).includes(body.kind);
}
