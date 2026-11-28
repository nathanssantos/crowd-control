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
  type TalkAction,
  wakePhrasesOf,
} from '@crowd-control/protocol';
import type { EventStore } from '../event-store.ts';
import type { WorkspaceManager } from '../workspace-manager.ts';
import { createLevelsBroadcast, type LevelsBroadcast } from './levels-broadcast.ts';
import { createPersonaFile, type PersonaFile } from './persona-file.ts';

export interface AssistantHost {
  mode: AssistantMode;
  snapshot: () => AssistantSnapshot;
  talk: (action: TalkAction) => TalkOutcome;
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
  dataDirectory: string;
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
  const persona: PersonaFile = createPersonaFile({
    dataDirectory: options.dataDirectory,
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
    requestSpeech: (speech) => {
      manager.updateSettings({ assistant: { speech } });
    },
  });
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
    setMuted: (muted) => {
      runtime.setMuted(muted);
      return runtime.status();
    },
    stopSpeaking: () => {
      runtime.stopSpeaking();
    },
    simulate: voice === null ? null : (body) => voice.simulate(body),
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
    },
    stop: () => {
      stopListening();
      stopWatching();
      runtime.dispose();
    },
  };
}
