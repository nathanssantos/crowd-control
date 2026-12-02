import type { VoiceCommand, VoiceEvent, VoicePipeline } from '@crowd-control/assistant-runtime';
import type {
  PipelineUnavailableReason,
  VoicePipelineController,
  WindowEvent,
} from '@crowd-control/assistant-voice-pipeline';
import type {
  AssistantModel,
  AssistantVoice,
  AssistantWindowStatus,
  VoiceProblem,
} from '@crowd-control/protocol';

export type NativeWindowState = Extract<WindowEvent, { kind: 'changed' }>['state'];
type MenuEntries = Parameters<VoicePipelineController['setWindowMenu']>[0];

export type NativeVoice = Pick<
  VoicePipelineController,
  | 'listen'
  | 'send'
  | 'settingsChanged'
  | 'showWindow'
  | 'hideWindow'
  | 'moveWindowToPerson'
  | 'setWindowInteractive'
  | 'setWindowMenu'
  | 'listenWindow'
  | 'voices'
  | 'installVoice'
  | 'diagnoseWake'
  | 'listenWakeDiagnostics'
  | 'audioDevices'
  | 'listenAudioDevices'
> & { stop: () => Promise<void> };

export type NativeVoiceStart =
  | { available: true; voice: NativeVoice }
  | { available: false; reason: PipelineUnavailableReason; detail: string };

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
  detach: () => void;
}

export function deferredVoice(): DeferredVoice {
  const listeners = new Set<(event: VoiceEvent) => void>();
  let waiting: VoiceCommand[] | null = [];
  let attached: VoicePipeline | null = null;
  let stopHearing: () => void = () => undefined;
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
      captureFlowing: () => attached?.captureFlowing?.() ?? true,
    },
    attach: (voice) => {
      attached = voice;
      stopHearing = voice.listen((event) => {
        for (const listener of listeners) listener(event);
      });
      for (const command of waiting ?? []) voice.send(command);
      waiting = null;
    },
    drop: () => {
      waiting = null;
    },
    detach: () => {
      stopHearing();
      stopHearing = () => undefined;
      attached = null;
      waiting = [];
    },
  };
}

const MODEL_MENU_PREFIX = 'assistant.model:';
const EFFORT_MENU_PREFIX = 'assistant.effort:';
const DEFAULT_EFFORT_MENU_ID = `${EFFORT_MENU_PREFIX}default`;
const VOICE_MENU_PREFIX = 'assistant.voice:';

const EFFORT_WORDS: Readonly<Record<string, string>> = {
  low: 'Baixo',
  medium: 'Médio',
  high: 'Alto',
  xhigh: 'Muito alto',
  max: 'Máximo',
};

export interface MenuChoices {
  models: readonly AssistantModel[];
  model: string;
  effort: string | null;
  handedOver: boolean;
  voices: readonly AssistantVoice[];
  voice: string;
}

export const OPEN_IN_CLAUDE_CODE_MENU_ID = 'assistant.openInClaudeCode';
export const TAKE_BACK_MENU_ID = 'assistant.takeBack';

function windowEntries(state: NativeWindowState | null): MenuEntries {
  return [
    { id: 'window.maximize', label: 'Maximizar' },
    { id: 'window.fullScreen', label: 'Tela cheia', checked: state?.fullScreen ?? false },
    { id: 'window.compact', label: 'Tamanho compacto' },
    ...(state === null || state.mode === 'widget'
      ? [
          { id: 'window.larger', label: 'Maior' },
          { id: 'window.smaller', label: 'Menor' },
        ]
      : []),
    {
      id: 'window.toggleAlwaysOnTop',
      label: 'Sempre na frente',
      checked: state?.alwaysOnTop ?? false,
    },
  ];
}

function effortEntry(choices: MenuChoices): MenuEntries[number] {
  const current = choices.models.find((model) => model.id === choices.model);
  const levels = current?.effortLevels ?? [];
  const accepted =
    choices.effort !== null && levels.includes(choices.effort) ? choices.effort : null;
  return {
    label: 'Esforço',
    enabled: levels.length > 0,
    items: [
      { id: DEFAULT_EFFORT_MENU_ID, label: 'Padrão do modelo', checked: accepted === null },
      ...levels.map((level) => ({
        id: `${EFFORT_MENU_PREFIX}${level}`,
        label: EFFORT_WORDS[level] ?? level,
        checked: level === accepted,
      })),
    ],
  };
}

function choiceEntries(choices: MenuChoices): MenuEntries {
  return [
    {
      label: 'Modelo',
      items: choices.models.map((model) => ({
        id: `${MODEL_MENU_PREFIX}${model.id}`,
        label: model.label,
        checked: model.id === choices.model,
      })),
    },
    effortEntry(choices),
    {
      label: 'Voz',
      enabled: choices.voices.some((each) => each.installed),
      items: choices.voices
        .filter((each) => each.installed)
        .map((each) => ({
          id: `${VOICE_MENU_PREFIX}${each.id}`,
          label: `${each.label} · ${each.accent}`,
          checked: each.id === choices.voice,
        })),
    },
  ];
}

export function windowMenu(state: NativeWindowState | null, choices: MenuChoices): MenuEntries {
  return [
    ...windowEntries(state),
    { separator: true },
    ...choiceEntries(choices),
    { separator: true },
    choices.handedOver
      ? { id: TAKE_BACK_MENU_ID, label: 'Fechar a conversa no Claude Code' }
      : { id: OPEN_IN_CLAUDE_CODE_MENU_ID, label: 'Abrir no Claude Code' },
    { separator: true },
    { id: 'window.hide', label: 'Esconder' },
  ];
}

export function chosenFromMenu(
  id: string,
): { model: string } | { effort: string | null } | { voice: string } | null {
  if (id.startsWith(MODEL_MENU_PREFIX)) return { model: id.slice(MODEL_MENU_PREFIX.length) };
  if (id.startsWith(VOICE_MENU_PREFIX)) return { voice: id.slice(VOICE_MENU_PREFIX.length) };
  if (id === DEFAULT_EFFORT_MENU_ID) return { effort: null };
  if (id.startsWith(EFFORT_MENU_PREFIX)) return { effort: id.slice(EFFORT_MENU_PREFIX.length) };
  return null;
}

export function windowStatusOf(state: NativeWindowState): AssistantWindowStatus {
  return {
    available: true,
    visible: state.visible,
    seen: state.seen,
    mode: state.mode,
    fullScreen: state.fullScreen,
    size: { width: state.frame.width, height: state.frame.height },
    clicksPass: !state.interactive,
  };
}

export function menuSignature(state: NativeWindowState, choices: MenuChoices): string {
  return JSON.stringify([
    state.mode,
    state.fullScreen,
    state.alwaysOnTop,
    choices.model,
    choices.effort,
    choices.handedOver,
    choices.voice,
    choices.voices.filter((each) => each.installed).map((each) => each.id),
  ]);
}
