import type { VoiceCommand, VoiceEvent, VoicePipeline } from '@crowd-control/assistant-runtime';
import type {
  PipelineUnavailableReason,
  VoicePipelineController,
  WindowEvent,
} from '@crowd-control/assistant-voice-pipeline';
import type { AssistantWindowStatus, VoiceProblem } from '@crowd-control/protocol';

export type NativeWindowState = Extract<WindowEvent, { kind: 'changed' }>['state'];
type MenuEntries = Parameters<VoicePipelineController['setWindowMenu']>[0];

export type NativeVoice = Pick<
  VoicePipelineController,
  | 'listen'
  | 'send'
  | 'settingsChanged'
  | 'showWindow'
  | 'hideWindow'
  | 'setWindowInteractive'
  | 'setWindowMenu'
  | 'listenWindow'
> & { stop: () => Promise<void> };

export type NativeVoiceStart =
  | { available: true; voice: NativeVoice }
  | { available: false; reason: PipelineUnavailableReason; detail: string };

export const CLICKS_PASS_MENU_ID = 'assistant.clicksPass';

const PROBLEM_OF_REASON: Record<PipelineUnavailableReason, VoiceProblem> = {
  helper_missing: 'helper_missing',
  voice_environment_missing: 'voice_environment_missing',
  models_missing: 'models_missing',
  start_failed: 'voice_start_failed',
};

export function voiceProblemOf(reason: PipelineUnavailableReason): VoiceProblem {
  return PROBLEM_OF_REASON[reason];
}

export interface DeferredVoice {
  pipeline: VoicePipeline;
  attach: (voice: VoicePipeline) => void;
  drop: () => void;
}

export function deferredVoice(): DeferredVoice {
  const listeners = new Set<(event: VoiceEvent) => void>();
  let waiting: VoiceCommand[] | null = [];
  let attached: VoicePipeline | null = null;
  return {
    pipeline: {
      listen: (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      send: (command) => {
        if (attached !== null) attached.send(command);
        else waiting?.push(command);
      },
    },
    attach: (voice) => {
      attached = voice;
      voice.listen((event) => {
        for (const listener of listeners) listener(event);
      });
      for (const command of waiting ?? []) voice.send(command);
      waiting = null;
    },
    drop: () => {
      waiting = null;
    },
  };
}

export function windowMenu(state: NativeWindowState | null): MenuEntries {
  return [
    { id: 'window.maximize', label: 'Maximizar' },
    { id: 'window.fullScreen', label: 'Tela cheia', checked: state?.fullScreen ?? false },
    { id: 'window.compact', label: 'Tamanho compacto' },
    {
      id: 'window.toggleAlwaysOnTop',
      label: 'Sempre na frente',
      checked: state?.alwaysOnTop ?? false,
    },
    { separator: true },
    {
      id: CLICKS_PASS_MENU_ID,
      label: 'Deixar os cliques passarem',
      checked: state === null ? false : !state.interactive,
    },
    { separator: true },
    { id: 'window.hide', label: 'Esconder' },
  ];
}

export function windowStatusOf(state: NativeWindowState): AssistantWindowStatus {
  return {
    available: true,
    visible: state.visible,
    mode: state.mode,
    fullScreen: state.fullScreen,
    size: { width: state.frame.width, height: state.frame.height },
    clicksPass: !state.interactive,
  };
}

export function menuSignature(state: NativeWindowState): string {
  return JSON.stringify([state.fullScreen, state.alwaysOnTop, state.interactive]);
}
