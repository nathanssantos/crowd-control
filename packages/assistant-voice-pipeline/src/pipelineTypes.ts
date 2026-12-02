import type {
  CommandName,
  CommandParams,
  CommandResult,
  ConnectionState,
  EventData,
  EventName,
  WindowMenuEntry,
  WindowState,
} from '@crowd-control/assistant-helper-client';
import type { RuntimeClock, VoicePipeline } from '@crowd-control/assistant-runtime';
import type {
  AssistantAudioDevices,
  AssistantVoice,
  VoiceInstallRefusal,
} from '@crowd-control/protocol';
import type { VoiceProcessCommand, VoiceProcessEvent, WakeOutcome } from './voiceProtocol.ts';

export interface HelperPort {
  command<C extends CommandName>(name: C, params?: CommandParams<C>): Promise<CommandResult<C>>;
  on<E extends EventName>(
    name: E,
    listener: (data: EventData<E>, uptimeNs: number) => void,
  ): () => void;
  onConnectionChange(listener: (state: ConnectionState) => void): () => void;
}

export interface VoiceProcessPort {
  command(name: VoiceProcessCommand, params?: Record<string, unknown>): Promise<unknown>;
  listen(listener: (event: VoiceProcessEvent) => void): () => void;
  onConnectionChange(listener: (state: ConnectionState) => void): () => void;
}

export interface PipelineSettings {
  name: string;
  wakePhrases: string[];
  voice: string;
  glossary: string[];
  endOfSpeechMs?: number;
  rate?: number;
  inputDeviceId?: string | null;
  outputDeviceId?: string | null;
}

export interface PipelineLogger {
  warn(message: string): void;
  info?(message: string): void;
}

export interface Hotkey {
  key: string;
  modifiers: ('command' | 'option' | 'control' | 'shift')[];
}

export interface PipelineCoreOptions {
  helper: HelperPort;
  voice: VoiceProcessPort;
  settings: () => PipelineSettings;
  clock: RuntimeClock;
  logger: PipelineLogger;
  hotkey?: Hotkey;
}

export interface PipelineDiagnostics {
  microphoneWanted: boolean;
  muted: boolean;
  capturing: boolean;
  voiceCaptureConnected: boolean;
  voiceProcessing: boolean;
  pushToTalk: 'none' | 'hold' | 'tap';
  pendingSpeeches: string[];
  playbackSampleRate: number;
  inputDevice: string | null;
  outputDevice: string | null;
}

export interface ShowWindow {
  url: string;
  token: string;
  mode?: 'widget' | 'window';
}

export type WindowEvent =
  | { kind: 'changed'; state: WindowState }
  | { kind: 'menu_selected'; id: string }
  | { kind: 'loaded'; url: string };

export type MicrophoneState = 'off' | 'starting' | 'live' | 'failed';

export type HealthEvent =
  | { kind: 'microphone'; state: MicrophoneState; reason: string | null }
  | { kind: 'output'; state: 'live' | 'failed'; reason: string | null };

export interface WakeHeard {
  outcome: WakeOutcome;
  text: string | null;
  lonePhraseText: string | null;
  seconds: number;
  audioStartAt: string;
  audioEndAt: string;
}

export type WakeDiagnosticsEvent = { kind: 'heard'; heard: WakeHeard } | { kind: 'ended' };

export interface WakeDiagnosticsWindow {
  untilAt: string | null;
}

export interface VoicePipelineController extends VoicePipeline {
  captureFlowing: () => boolean;
  listenHealth: (listener: (event: HealthEvent) => void) => () => void;
  health: () => {
    microphone: MicrophoneState;
    microphoneReason: string | null;
    output: 'unknown' | 'live' | 'failed';
  };
  start: () => Promise<void>;
  talk: (action: TalkAction) => void;
  showWindow: (window: ShowWindow) => Promise<WindowState | undefined>;
  hideWindow: () => Promise<WindowState | undefined>;
  moveWindowToPerson: () => Promise<WindowState | undefined>;
  setWindowInteractive: (interactive: boolean) => Promise<WindowState | undefined>;
  setWindowMenu: (items: WindowMenuEntry[]) => Promise<WindowState | undefined>;
  listenWindow: (listener: (event: WindowEvent) => void) => () => void;
  setSpeechVolume: (volume: number) => Promise<void>;
  settingsChanged: () => void;
  voices: () => Promise<AssistantVoice[]>;
  installVoice: (id: string) => Promise<VoiceInstallResult>;
  diagnostics: () => PipelineDiagnostics;
  audioDevices: () => AssistantAudioDevices | null;
  listenAudioDevices: (listener: (devices: AssistantAudioDevices) => void) => () => void;
  diagnoseWake: (enabled: boolean) => Promise<WakeDiagnosticsWindow>;
  listenWakeDiagnostics: (listener: (event: WakeDiagnosticsEvent) => void) => () => void;
  dispose: () => void;
}

export const DUCK_LEVEL = 0.3;
export const TAP_MS = 350;
export const TAP_TIMEOUT_SECONDS = 8;
export const ECHO_TAIL_MS = 400;
export const WAKE_REQUEST_WAIT_MS = 1000 * 8; // 8 s
export const LONGEST_TEXT_WAIT_MS = 1000 * 15; // 15 s

export type TalkAction = 'press' | 'release' | 'tap';

export type VoiceInstallResult =
  { installed: true; sizeBytes: number } | { installed: false; reason: VoiceInstallRefusal };

export const VOICE_INSTALL_WAIT_MS = 1000 * 120; // 2 min
export const NOISE_FLOOR_DBFS = -110;
export const MICROPHONE_SILENT_REASON = 'the microphone delivers only silence';
export const MICROPHONE_WENT_SILENT_REASON = 'the microphone went silent';
export const MICROPHONE_PERMISSION_REASON = 'the microphone permission is missing';
export const MICROPHONE_UNASKED_REASON = 'the microphone permission was never asked';
export const MICROPHONE_ASKING_REASON = 'waiting for the answer to the microphone dialog';
export const PERMISSION_RECHECK_MS = 1000 * 5; // 5 s
export const SILENT_MICROPHONE_MS = 1000 * 5; // 5 s
export const CAPTURE_RETRY_DELAYS_MS = [500, 1000, 2000, 4000, 8000];
export const FIRST_AUDIO_MS = 3000;
export const VOICE_CAPTURE_WAIT_MS = 1000 * 10; // 10 s
export const OUTPUT_START_MS = 3000;
