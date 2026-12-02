import type {
  CommandName,
  CommandParams,
  CommandResult,
} from '@crowd-control/assistant-helper-client';

export type AudioDevices = CommandResult<'audio.devices'>;
type FirstAudio = CommandResult<'capture.start'>['firstAudio'];
type DeviceFormat = NonNullable<NonNullable<FirstAudio>['inputFormat']>;

export function describeDevice(device: AudioDevices['input']): string {
  return device === null ? 'none' : `${device.name} (${device.transport})`;
}

export function describeFormat({ sampleRate, channels }: DeviceFormat): string {
  return `${String(Math.round(sampleRate))} Hz x${String(channels)}`;
}

function describeDeviceAndFormat(
  device: AudioDevices['input'],
  format: DeviceFormat | null,
): string {
  if (format === null) return describeDevice(device);
  if (device === null) return `none (${describeFormat(format)})`;
  return `${device.name} (${device.transport}, ${describeFormat(format)})`;
}

const ENGINE_ORIGIN_SUFFIX = { kept: ', kept engine', built: ', new engine' } as const;

export function describeFirstAudio(firstAudio: FirstAudio): string | null {
  if (firstAudio == null) return null;
  const { afterMs, attempts, engineRestarts, input, inputFormat, engine } = firstAudio;
  return (
    `capture started: first audio after ${String(afterMs)} ms, ` +
    `input ${describeDeviceAndFormat(input, inputFormat)}, ` +
    `attempts ${String(attempts)}, engine restarts ${String(engineRestarts)}` +
    (engine === null ? '' : ENGINE_ORIGIN_SUFFIX[engine])
  );
}
import type { VoiceEvent } from '@crowd-control/assistant-runtime';
import type { AssistantAudioDevices } from '@crowd-control/protocol';
import type {
  HealthEvent,
  MicrophoneState,
  PipelineCoreOptions,
  VoiceInstallResult,
  WakeDiagnosticsEvent,
  WindowEvent,
} from './pipelineTypes.ts';
import type { VoiceProcessCommand } from './voiceProtocol.ts';

export const VOICE_PROCESSING = true;

export type PushToTalkMode = 'none' | 'hold' | 'tap';

type Cancellation = (() => void) | null;

export interface PipelineState {
  microphoneState: MicrophoneState;
  microphoneReason: string | null;
  outputState: 'unknown' | 'live' | 'failed';
  retryAttempt: number;
  cancelRetry: Cancellation;
  cancelFirstAudio: Cancellation;
  heardSilenceOnly: boolean;
  microphoneHealth: string;
  nextStartAt: number;
  permissionMissing: boolean;
  mayAsk: boolean;
  asking: boolean;
  cancelPermissionWatch: Cancellation;
  followUpUntil: number | null;
  followUpTap: boolean;
  followUpEndOfSpeechMs: number | undefined;
  continuationTap: boolean;
  hungUp: boolean;
  closedByThePerson: boolean;
  awaitingText: boolean;
  heldSpeechStart: VoiceEvent | null;
  heldSpeechEnd: VoiceEvent | null;
  cancelTextWait: Cancellation;
  cancelFollowUpOpen: Cancellation;
  cancelWakeWait: Cancellation;
  silentSince: number | null;
  cancelVoiceWait: Cancellation;
  microphoneWanted: boolean;
  muted: boolean;
  ducked: boolean;
  speechVolume: number;
  wakeEnabled: boolean;
  wakeDiagnosing: boolean;
  capturing: boolean;
  voiceCaptureConnected: boolean;
  pushToTalk: PushToTalkMode;
  pressedAt: number;
  speechOpen: boolean;
  holder: string | null;
  audioDevices: AudioDevices | null;
  preferredDevicesSent: string;
  audioEngineLines: Map<'output' | 'input' | 'voice', string>;
  playbackSampleRate: number;
  configured: string;
  captureChain: Promise<void>;
}

export interface PipelineContext {
  options: PipelineCoreOptions;
  state: PipelineState;
  listeners: Set<(event: VoiceEvent) => void>;
  healthListeners: Set<(event: HealthEvent) => void>;
  windowListeners: Set<(event: WindowEvent) => void>;
  wakeDiagnosticsListeners: Set<(event: WakeDiagnosticsEvent) => void>;
  audioDevicesListeners: Set<(devices: AssistantAudioDevices) => void>;
  outputWatches: Map<string, () => void>;
  subscriptions: (() => void)[];
  pending: Set<string>;
  installs: Map<string, ((result: VoiceInstallResult) => void)[]>;
  emit: (event: VoiceEvent) => void;
  warn: (what: string) => (error: unknown) => void;
  callHelper: <C extends CommandName>(
    name: C,
    params?: CommandParams<C>,
  ) => Promise<CommandResult<C> | undefined>;
  callVoice: (name: VoiceProcessCommand, params?: Record<string, unknown>) => Promise<unknown>;
}

function initialState(): PipelineState {
  return {
    microphoneState: 'off',
    microphoneReason: null,
    outputState: 'unknown',
    retryAttempt: 0,
    cancelRetry: null,
    cancelFirstAudio: null,
    heardSilenceOnly: false,
    microphoneHealth: 'delivering',
    nextStartAt: 0,
    permissionMissing: false,
    mayAsk: false,
    asking: false,
    cancelPermissionWatch: null,
    followUpUntil: null,
    followUpTap: false,
    followUpEndOfSpeechMs: undefined,
    continuationTap: false,
    hungUp: false,
    closedByThePerson: false,
    awaitingText: false,
    heldSpeechStart: null,
    heldSpeechEnd: null,
    cancelTextWait: null,
    cancelFollowUpOpen: null,
    cancelWakeWait: null,
    silentSince: null,
    cancelVoiceWait: null,
    microphoneWanted: false,
    muted: false,
    ducked: false,
    speechVolume: 1,
    wakeEnabled: false,
    wakeDiagnosing: false,
    capturing: false,
    voiceCaptureConnected: false,
    pushToTalk: 'none',
    pressedAt: 0,
    speechOpen: false,
    holder: null,
    audioDevices: null,
    preferredDevicesSent: '',
    audioEngineLines: new Map(),
    playbackSampleRate: 16_000,
    configured: '',
    captureChain: Promise.resolve(),
  };
}

export function createPipelineContext(options: PipelineCoreOptions): PipelineContext {
  const { helper, voice, logger } = options;
  const listeners = new Set<(event: VoiceEvent) => void>();
  const warn = (what: string) => (error: unknown) => {
    logger.warn(`${what}: ${error instanceof Error ? error.message : String(error)}`);
  };
  return {
    options,
    state: initialState(),
    listeners,
    healthListeners: new Set(),
    windowListeners: new Set(),
    wakeDiagnosticsListeners: new Set(),
    audioDevicesListeners: new Set(),
    outputWatches: new Map(),
    subscriptions: [],
    pending: new Set(),
    installs: new Map(),
    emit: (event) => {
      for (const listener of [...listeners]) listener(event);
    },
    warn,
    callHelper: (name, params) =>
      helper.command(name, params).catch((error: unknown) => {
        warn(name)(error);
        return undefined;
      }),
    callVoice: (name, params) =>
      voice.command(name, params).catch((error: unknown) => {
        warn(name)(error);
        return undefined;
      }),
  };
}
