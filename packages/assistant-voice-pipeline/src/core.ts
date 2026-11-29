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
import {
  CONTINUE_WINDOW_MS,
  type RuntimeClock,
  type VoiceCommand,
  type VoiceEvent,
  type VoicePipeline,
} from '@crowd-control/assistant-runtime';
import {
  type AssistantVoice,
  assistantVoiceSchema,
  type VoiceInstallRefusal,
} from '@crowd-control/protocol';
import { z } from 'zod';
import { holderOf, isoFromEpochMs, utteranceFrom } from './mapping.ts';
import { VoiceCommandError } from './voiceCommandError.ts';
import {
  askForMicrophone,
  type MicrophoneStatus,
  microphoneStatus,
} from './microphone-permission.ts';
import {
  type InstallFailureReason,
  speakStopSchema,
  type VoiceProcessCommand,
  type VoiceProcessEvent,
  voiceHelloSchema,
} from './voiceProtocol.ts';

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
}

export interface PipelineLogger {
  warn(message: string): void;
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

export interface VoicePipelineController extends VoicePipeline {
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
  setWindowInteractive: (interactive: boolean) => Promise<WindowState | undefined>;
  setWindowMenu: (items: WindowMenuEntry[]) => Promise<WindowState | undefined>;
  listenWindow: (listener: (event: WindowEvent) => void) => () => void;
  setSpeechVolume: (volume: number) => Promise<void>;
  settingsChanged: () => void;
  voices: () => Promise<AssistantVoice[]>;
  installVoice: (id: string) => Promise<VoiceInstallResult>;
  diagnostics: () => PipelineDiagnostics;
  dispose: () => void;
}

export const DUCK_LEVEL = 0.3;
export const TAP_MS = 350;
export const TAP_TIMEOUT_SECONDS = 8;
export const ECHO_TAIL_MS = 400;
export const WAKE_REQUEST_WAIT_MS = 1000 * 8; // 8 s
export const LONGEST_TEXT_WAIT_MS = 1000 * 15; // 15 s
export const SHORTEST_FOLLOW_UP_MS = 1000;

export type TalkAction = 'press' | 'release' | 'tap';

export type VoiceInstallResult =
  { installed: true; sizeBytes: number } | { installed: false; reason: VoiceInstallRefusal };

export const VOICE_INSTALL_WAIT_MS = 1000 * 120; // 2 min
const UNKNOWN_VOICE_CODE = 'param.invalid';
const INSTALL_FAILED_CODE = 'voice.installFailed';
const CHECKSUM_FAILURE = /\b(?:sha256|size|checksum)\b/u;
const voicesResultSchema = z.object({ voices: z.array(assistantVoiceSchema) });

function installRefusalOf(data: {
  message: string;
  tls?: boolean | undefined;
  reason?: InstallFailureReason | undefined;
}): VoiceInstallRefusal {
  if (data.reason !== undefined) return data.reason;
  if (data.tls === true) return 'tls';
  return CHECKSUM_FAILURE.test(data.message) ? 'checksum' : 'network';
}

interface TapOptions {
  timeoutSeconds?: number;
  endOfSpeechMs?: number;
  continuation?: boolean;
}
export const NOISE_FLOOR_DBFS = -110;
export const MICROPHONE_SILENT_REASON = 'the microphone delivers only silence';
export const MICROPHONE_WENT_SILENT_REASON = 'the microphone went silent';
export const MICROPHONE_PERMISSION_REASON = 'the microphone permission is missing';
export const MICROPHONE_UNASKED_REASON = 'the microphone permission was never asked';
export const MICROPHONE_ASKING_REASON = 'waiting for the answer to the microphone dialog';
const PROBLEM_OF_REASON: Readonly<
  Record<string, 'permission' | 'permission_unasked' | 'permission_pending'>
> = {
  [MICROPHONE_PERMISSION_REASON]: 'permission',
  [MICROPHONE_UNASKED_REASON]: 'permission_unasked',
  [MICROPHONE_ASKING_REASON]: 'permission_pending',
};
export const PERMISSION_RECHECK_MS = 1000 * 5; // 5 s
export const SILENT_MICROPHONE_MS = 1000 * 5; // 5 s
export const CAPTURE_RETRY_DELAYS_MS = [500, 1000, 2000, 4000, 8000];
export const FIRST_AUDIO_MS = 3000;
export const VOICE_CAPTURE_WAIT_MS = 1000 * 10; // 10 s
export const OUTPUT_START_MS = 3000;

export function createPipelineCore(options: PipelineCoreOptions): VoicePipelineController {
  const { helper, voice, clock, logger } = options;
  const listeners = new Set<(event: VoiceEvent) => void>();
  const healthListeners = new Set<(event: HealthEvent) => void>();
  let microphoneState: MicrophoneState = 'off';
  let microphoneReason: string | null = null;
  let outputState: 'unknown' | 'live' | 'failed' = 'unknown';
  let retryAttempt = 0;
  let cancelRetry: (() => void) | null = null;
  let cancelFirstAudio: (() => void) | null = null;
  let heardSilenceOnly = false;
  let microphoneHealth = 'delivering';
  let nextStartAt = 0;
  let permissionMissing = false;
  let mayAsk = false;
  let asking = false;
  let cancelPermissionWatch: (() => void) | null = null;
  let followUpUntil: number | null = null;
  let followUpTap = false;
  let followUpEndOfSpeechMs: number | undefined;
  let continuationTap = false;
  let closedByThePerson = false;
  let awaitingText = false;
  let heldSpeechStart: VoiceEvent | null = null;
  let cancelTextWait: (() => void) | null = null;
  let cancelFollowUpOpen: (() => void) | null = null;
  let cancelWakeWait: (() => void) | null = null;
  let silentSince: number | null = null;
  let cancelVoiceWait: (() => void) | null = null;
  const outputWatches = new Map<string, () => void>();
  const windowListeners = new Set<(event: WindowEvent) => void>();
  const subscriptions: (() => void)[] = [];
  const pending = new Set<string>();
  let microphoneWanted = false;
  let muted = false;
  let ducked = false;
  let speechVolume = 1;
  let wakeEnabled = false;
  let capturing = false;
  let voiceCaptureConnected = false;
  const voiceProcessing = true;
  let pushToTalk: 'none' | 'hold' | 'tap' = 'none';
  let pressedAt = 0;
  let speechOpen = false;
  let holder: string | null = null;
  let playbackSampleRate = 16_000;
  let configured = '';
  let captureChain: Promise<void> = Promise.resolve();

  const emit = (event: VoiceEvent) => {
    for (const listener of [...listeners]) listener(event);
  };

  const warn = (what: string) => (error: unknown) => {
    logger.warn(`${what}: ${error instanceof Error ? error.message : String(error)}`);
  };

  const callHelper = <C extends CommandName>(name: C, params?: CommandParams<C>) =>
    helper.command(name, params).catch((error: unknown) => {
      warn(name)(error);
      return undefined;
    });

  const callVoice = (name: VoiceProcessCommand, params?: Record<string, unknown>) =>
    voice.command(name, params).catch((error: unknown) => {
      warn(name)(error);
      return undefined;
    });

  const captureWanted = () => !muted && (microphoneWanted || pushToTalk !== 'none');

  const setMicrophone = (state: MicrophoneState, reason: string | null = null) => {
    if (state === microphoneState && reason === microphoneReason) return;
    microphoneState = state;
    microphoneReason = reason;
    for (const listener of [...healthListeners]) listener({ kind: 'microphone', state, reason });
    const problem = (reason === null ? undefined : PROBLEM_OF_REASON[reason]) ?? 'silent';
    const health = state === 'failed' ? problem : 'delivering';
    if (health !== microphoneHealth) {
      microphoneHealth = health;
      emit(
        state === 'failed'
          ? { kind: 'microphone_health', delivering: false, problem }
          : { kind: 'microphone_health', delivering: true },
      );
    }
  };

  const setOutput = (state: 'live' | 'failed', reason: string | null = null) => {
    if (state === outputState && reason === null) return;
    outputState = state;
    for (const listener of [...healthListeners]) listener({ kind: 'output', state, reason });
  };

  const clearMicrophoneTimers = () => {
    cancelRetry?.();
    cancelRetry = null;
    cancelFirstAudio?.();
    cancelFirstAudio = null;
    cancelVoiceWait?.();
    cancelVoiceWait = null;
  };

  const retryAt = (at: number) => {
    cancelRetry?.();
    cancelRetry = clock.after(Math.max(0, at - clock.now().getTime()), () => {
      cancelRetry = null;
      void reconcileCapture();
    });
  };

  const scheduleRetry = () => {
    const delay =
      CAPTURE_RETRY_DELAYS_MS[Math.min(retryAttempt, CAPTURE_RETRY_DELAYS_MS.length - 1)] ?? 0;
    retryAttempt += 1;
    nextStartAt = clock.now().getTime() + delay;
    retryAt(nextStartAt);
  };

  const watchPermission = () => {
    if (cancelPermissionWatch !== null) return;
    cancelPermissionWatch = clock.after(PERMISSION_RECHECK_MS, () => {
      cancelPermissionWatch = null;
      void helper
        .command('permissions.status', { includeNotifications: false })
        .then((status) => status.microphone === 'granted')
        .catch(() => false)
        .then((granted) => {
          if (!granted) {
            watchPermission();
            return;
          }
          permissionMissing = false;
          nextStartAt = 0;
          if (!captureWanted()) setMicrophone('off');
          void reconcileCapture();
        });
    });
  };

  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      clock.after(ms, resolve);
    });

  const askNow = () => {
    mayAsk = false;
    asking = true;
    cancelPermissionWatch?.();
    cancelPermissionWatch = null;
    setMicrophone('failed', MICROPHONE_ASKING_REASON);
    void askForMicrophone(helper, { now: () => clock.now().getTime(), sleep }).then((answer) => {
      asking = false;
      if (answer === 'granted') {
        permissionMissing = false;
        nextStartAt = 0;
        if (!captureWanted()) setMicrophone('off');
        void reconcileCapture();
        return;
      }
      setMicrophone(
        'failed',
        answer === 'denied' ? MICROPHONE_PERMISSION_REASON : MICROPHONE_UNASKED_REASON,
      );
      watchPermission();
    });
  };

  const permissionRefused = async () => {
    const status = await microphoneStatus(helper).catch((): MicrophoneStatus => 'undetermined');
    if (status === 'refused') {
      setMicrophone('failed', MICROPHONE_PERMISSION_REASON);
      watchPermission();
      return;
    }
    if (status === 'granted') {
      permissionMissing = false;
      scheduleRetry();
      return;
    }
    if (mayAsk) {
      askNow();
      return;
    }
    if (!asking) setMicrophone('failed', MICROPHONE_UNASKED_REASON);
    watchPermission();
  };

  const personWantsMicrophone = () => {
    if (asking) return;
    mayAsk = true;
    if (permissionMissing && microphoneReason === MICROPHONE_UNASKED_REASON) askNow();
  };

  const restartCapture = (reason: string) => {
    setMicrophone('failed', reason);
    captureChain = captureChain.then(async () => {
      await callHelper('capture.stop');
      capturing = false;
      scheduleRetry();
    });
  };

  const awaitFirstAudio = () => {
    cancelFirstAudio?.();
    heardSilenceOnly = false;
    silentSince = null;
    cancelFirstAudio = clock.after(FIRST_AUDIO_MS, () => {
      cancelFirstAudio = null;
      if (!capturing || microphoneState === 'live') return;
      restartCapture(
        heardSilenceOnly ? MICROPHONE_SILENT_REASON : 'the microphone started but no audio arrived',
      );
    });
  };

  const awaitVoiceCapture = () => {
    if (cancelVoiceWait !== null || voiceCaptureConnected) return;
    cancelVoiceWait = clock.after(VOICE_CAPTURE_WAIT_MS, () => {
      cancelVoiceWait = null;
      if (captureWanted() && !voiceCaptureConnected) {
        setMicrophone('failed', 'the voice process is not reading the capture');
      }
    });
  };

  const reconcileCapture = () => {
    captureChain = captureChain.then(async () => {
      const wanted = captureWanted();
      if (wanted && !capturing) {
        if (permissionMissing) {
          watchPermission();
          return;
        }
        if (clock.now().getTime() < nextStartAt) {
          if (cancelRetry === null) retryAt(nextStartAt);
          return;
        }
        if (microphoneState === 'off') setMicrophone('starting');
        if (!voiceCaptureConnected) {
          awaitVoiceCapture();
          return;
        }
        cancelVoiceWait?.();
        cancelVoiceWait = null;
        await callVoice('capture.reset');
        if (!captureWanted()) return;
        const failure = await helper
          .command('capture.start', { voiceProcessing })
          .then(() => null)
          .catch((error: unknown) => {
            const code = (error as { code?: string }).code;
            if (code === 'capture.alreadyRunning') return null;
            if (code === 'permission.missing') return MICROPHONE_PERMISSION_REASON;
            warn('capture.start')(error);
            return error instanceof Error ? error.message : String(error);
          });
        if (failure === null) {
          mayAsk = false;
          capturing = true;
          awaitFirstAudio();
        } else if (failure === MICROPHONE_PERMISSION_REASON) {
          permissionMissing = true;
          await permissionRefused();
        } else {
          setMicrophone('failed', failure);
          scheduleRetry();
        }
      } else if (!wanted) {
        mayAsk = false;
        clearMicrophoneTimers();
        if (capturing) {
          await callHelper('capture.stop');
          capturing = false;
        }
        if (!permissionMissing) setMicrophone('off');
      }
    });
    return captureChain;
  };

  const configureVoice = (force = false) => {
    const current = options.settings();
    const body = {
      name: current.name,
      wakePhrases: current.wakePhrases,
      glossary: current.glossary,
      voice: current.voice,
      playbackSampleRate,
      echoCancelled: voiceProcessing,
      ...(current.endOfSpeechMs === undefined ? {} : { endOfSpeechMs: current.endOfSpeechMs }),
      ...(current.rate === undefined ? {} : { rate: current.rate }),
    };
    const signature = JSON.stringify(body);
    if (!force && signature === configured) return Promise.resolve();
    configured = signature;
    return callVoice('configure', body).then(() => undefined);
  };

  const openFollowUp = () => {
    cancelFollowUpOpen?.();
    cancelFollowUpOpen = null;
    const mayOpen = () =>
      followUpUntil !== null &&
      !muted &&
      pushToTalk !== 'hold' &&
      pending.size === 0 &&
      cancelWakeWait === null &&
      pushToTalk === 'none';
    if (!mayOpen()) return;
    cancelFollowUpOpen = clock.after(ECHO_TAIL_MS, () => {
      cancelFollowUpOpen = null;
      if (!mayOpen() || followUpUntil === null) return;
      const remainingMs = followUpUntil - clock.now().getTime();
      if (remainingMs < SHORTEST_FOLLOW_UP_MS) {
        followUpUntil = null;
        return;
      }
      followUpTap = true;
      openPushToTalk('tap', {
        timeoutSeconds: Math.round(remainingMs / 100) / 10,
        ...(followUpEndOfSpeechMs === undefined ? {} : { endOfSpeechMs: followUpEndOfSpeechMs }),
      });
    });
  };

  const openContinuation = () => {
    if (muted || pushToTalk !== 'none' || pending.size > 0) return;
    continuationTap = true;
    openPushToTalk('tap', { timeoutSeconds: CONTINUE_WINDOW_MS / 1000, continuation: true });
  };

  const closeContinuation = () => {
    if (!continuationTap) return;
    continuationTap = false;
    if (pushToTalk === 'tap' && !speechOpen) endPushToTalk('ptt.cancel');
  };

  const closeFollowUp = () => {
    followUpUntil = null;
    cancelFollowUpOpen?.();
    cancelFollowUpOpen = null;
    if (followUpTap && pushToTalk === 'tap') endPushToTalk('ptt.cancel');
    followUpTap = false;
  };

  const finishSpeech = (speechId: string, completed: boolean) => {
    if (!pending.delete(speechId)) return;
    emit({ kind: 'spoken', speechId, completed });
    if (pending.size === 0) openFollowUp();
  };

  const abandonSpeeches = () => {
    for (const speechId of [...pending]) finishSpeech(speechId, false);
  };

  const endPushToTalk = (command: 'ptt.close' | 'ptt.cancel' | null) => {
    pushToTalk = 'none';
    if (command !== null) void callVoice(command);
    void reconcileCapture();
  };

  const openPushToTalk = (mode: 'hold' | 'tap', tap: TapOptions = {}) => {
    pushToTalk = mode;
    const glossary = options.settings().glossary;
    const { timeoutSeconds = TAP_TIMEOUT_SECONDS, endOfSpeechMs, continuation = false } = tap;
    void callVoice(
      'ptt.open',
      mode === 'hold'
        ? { glossary, mode }
        : {
            glossary,
            mode,
            timeoutSeconds,
            ...(endOfSpeechMs === undefined ? {} : { endOfSpeechMs }),
            ...(continuation ? { continuation } : {}),
          },
    );
    void reconcileCapture();
  };

  const holdStarted = () => {
    if (muted) return;
    continuationTap = false;
    if (pushToTalk !== 'none') void callVoice('ptt.cancel');
    pressedAt = clock.now().getTime();
    openPushToTalk('hold');
  };

  const holdEnded = () => {
    if (pushToTalk !== 'hold') return;
    if (clock.now().getTime() - pressedAt < TAP_MS) {
      void callVoice('ptt.cancel');
      openPushToTalk('tap');
      return;
    }
    closedByThePerson = true;
    endPushToTalk('ptt.close');
  };

  const tapped = () => {
    if (muted) return;
    if (pushToTalk === 'none') {
      openPushToTalk('tap');
      return;
    }
    closedByThePerson = true;
    endPushToTalk('ptt.close');
  };

  const talk = (action: TalkAction) => {
    if (action === 'press') holdStarted();
    else if (action === 'release') holdEnded();
    else tapped();
  };

  const pressed = () => {
    emit({ kind: 'push_to_talk', pressed: true });
    holdStarted();
  };

  const released = () => {
    emit({ kind: 'push_to_talk', pressed: false });
    holdEnded();
  };

  const releaseSpeechStart = () => {
    awaitingText = false;
    cancelTextWait?.();
    cancelTextWait = null;
    const held = heldSpeechStart;
    heldSpeechStart = null;
    if (held !== null) emit(held);
  };

  const requestAudioEnded = () => {
    awaitingText = true;
    cancelTextWait?.();
    cancelTextWait = clock.after(LONGEST_TEXT_WAIT_MS, releaseSpeechStart);
    if (closedByThePerson) return;
    openContinuation();
  };

  const speechStarted = (audioAt: number, overlapsAssistant: boolean) => {
    if (speechOpen) return;
    speechOpen = true;
    const started: VoiceEvent = {
      kind: 'speech_started',
      at: isoFromEpochMs(audioAt),
      overlapsAssistant,
    };
    if (awaitingText && !overlapsAssistant) {
      heldSpeechStart = started;
      return;
    }
    emit(started);
  };

  const installs = new Map<string, ((result: VoiceInstallResult) => void)[]>();

  const settleInstall = (id: string, result: VoiceInstallResult) => {
    const waiting = installs.get(id) ?? [];
    installs.delete(id);
    for (const resolve of waiting) resolve(result);
  };

  const installVoice = (id: string): Promise<VoiceInstallResult> =>
    new Promise((resolve) => {
      let cancelTimeout: () => void = () => undefined;
      const done = (result: VoiceInstallResult) => {
        cancelTimeout();
        resolve(result);
      };
      installs.set(id, [...(installs.get(id) ?? []), done]);
      cancelTimeout = clock.after(VOICE_INSTALL_WAIT_MS, () => {
        settleInstall(id, { installed: false, reason: 'network' });
      });
      voice.command('voice.install', { id }).catch((error: unknown) => {
        const unknown = error instanceof VoiceCommandError && error.code === UNKNOWN_VOICE_CODE;
        settleInstall(id, { installed: false, reason: unknown ? 'unknown_voice' : 'network' });
      });
    });

  const onVoiceEvent = (event: VoiceProcessEvent) => {
    switch (event.name) {
      case 'audio.capture':
        voiceCaptureConnected = event.data.connected;
        if (!event.data.connected) capturing = false;
        void reconcileCapture();
        return;
      case 'wake':
        cancelWakeWait?.();
        cancelWakeWait = clock.after(WAKE_REQUEST_WAIT_MS, () => {
          cancelWakeWait = null;
          openFollowUp();
        });
        emit({
          kind: 'wake',
          phrase: event.data.phrase,
          at: isoFromEpochMs(event.data.audioEndAt ?? event.at),
          ...(event.data.utteranceId === undefined ? {} : { requestFollows: true }),
        });
        if (event.data.utteranceId !== undefined) requestAudioEnded();
        return;
      case 'speech.overAssistant':
        speechStarted(event.data.audioAt, true);
        return;
      case 'speech.started':
        speechStarted(event.data.audioAt, event.data.overAssistant);
        return;
      case 'speech.ended':
        speechOpen = false;
        emit({ kind: 'speech_ended', at: isoFromEpochMs(event.data.audioEndAt) });
        return;
      case 'ptt.closed': {
        const wasFollowUp = followUpTap || continuationTap;
        followUpTap = false;
        continuationTap = false;
        if (pushToTalk === 'tap') endPushToTalk(null);
        if (event.data.reason === 'speechEnded' || event.data.reason === 'maximumLength') {
          requestAudioEnded();
        } else if (wasFollowUp) {
          openFollowUp();
        }
        return;
      }
      case 'utterance':
        if (event.data.source !== 'pushToTalk') {
          cancelWakeWait?.();
          cancelWakeWait = null;
        }
        if (event.data.text.trim() === '') {
          closeContinuation();
          if (event.data.source === 'pushToTalk') openFollowUp();
        } else {
          followUpUntil = null;
        }
        emit({ kind: 'utterance', utterance: utteranceFrom(event.data) });
        if (event.data.text.trim() !== '') {
          const ended = closedByThePerson && event.data.source === 'pushToTalk';
          closedByThePerson = false;
          if (!ended && !continuationTap) openContinuation();
        }
        releaseSpeechStart();
        return;
      case 'utterance.dropped':
        closeContinuation();
        emit({ kind: 'utterance_dropped', reason: event.data.reason });
        releaseSpeechStart();
        return;
      case 'speak.finished':
        if (event.data.reason !== 'done') finishSpeech(event.data.id, false);
        return;
      case 'voice.installed':
        settleInstall(event.data.id, { installed: true, sizeBytes: event.data.sizeBytes });
        return;
      case 'error':
        if (event.data.code === INSTALL_FAILED_CODE && event.data.voice !== undefined) {
          settleInstall(event.data.voice, {
            installed: false,
            reason: installRefusalOf(event.data),
          });
        }
        if (event.data.speechId !== undefined) finishSpeech(event.data.speechId, false);
        if (event.data.code === 'transcription.failed') releaseSpeechStart();
        return;
      case 'speak.started': {
        const speechId = event.data.id;
        outputWatches.get(speechId)?.();
        outputWatches.set(
          speechId,
          clock.after(OUTPUT_START_MS, () => {
            outputWatches.delete(speechId);
            setOutput('failed', 'the speech did not reach the output');
          }),
        );
        return;
      }
      case 'model.state':
        return;
    }
  };

  const relayTiming = (speech: string | null, from?: number | null, until?: number | null) => {
    if (speech === null || (from == null && until == null)) return;
    const body: Record<string, unknown> = { speech };
    if (from != null) body.audibleFromUptimeNs = Math.round(from);
    if (until != null) body.audibleUntilUptimeNs = Math.round(until);
    void callVoice('playback.timing', body);
  };

  const applyHelperState = async () => {
    const hello = await callHelper('helper.hello');
    if (hello !== undefined) {
      playbackSampleRate = hello.playbackSampleRates.includes(24_000) ? 24_000 : 16_000;
    }
    if (options.hotkey !== undefined) {
      await callHelper('hotkey.set', {
        key: options.hotkey.key,
        modifiers: options.hotkey.modifiers,
      });
    }
    await callHelper('play.setVolume', { volume: speechVolume });
    if (ducked) await callHelper('play.duck', { level: DUCK_LEVEL });
    await callHelper('capture.setVoiceProcessing', { voiceProcessing });
  };

  const applyVoiceState = async () => {
    const hello = voiceHelloSchema.safeParse(await callVoice('voice.hello'));
    if (hello.success) voiceCaptureConnected = hello.data.captureConnected;
    await configureVoice(true);
    await callVoice('wake.set', { enabled: wakeEnabled });
    pushToTalk = 'none';
    await reconcileCapture();
  };

  const emitWindow = (event: WindowEvent) => {
    for (const listener of [...windowListeners]) listener(event);
  };

  const subscribeHelper = () => {
    subscriptions.push(
      helper.on('window.changed', (state) => {
        emitWindow({ kind: 'changed', state });
      }),
      helper.on('window.menuSelected', (data) => {
        emitWindow({ kind: 'menu_selected', id: data.id });
      }),
      helper.on('window.loaded', (data) => {
        emitWindow({ kind: 'loaded', url: data.url });
      }),
      helper.on('levels', (data) => {
        emit({
          kind: 'levels',
          input: data.input,
          output: data.output,
          ...(data.inputBands === undefined ? {} : { inputBands: data.inputBands }),
          ...(data.outputBands === undefined ? {} : { outputBands: data.outputBands }),
        });
      }),
      helper.on('mic.usersChanged', (data) => {
        const next = holderOf(data.processes);
        if (next === holder) return;
        holder = next;
        emit(
          next === null ? { kind: 'microphone_released' } : { kind: 'microphone_taken', by: next },
        );
      }),
      helper.on('hotkey.pressed', pressed),
      helper.on('hotkey.released', released),
      helper.on('levels', (data) => {
        if (!capturing) return;
        if (data.inputDbfs > NOISE_FLOOR_DBFS) {
          heardSilenceOnly = false;
          silentSince = null;
          if (microphoneState !== 'live') {
            cancelFirstAudio?.();
            cancelFirstAudio = null;
            retryAttempt = 0;
            setMicrophone('live');
          }
          return;
        }
        heardSilenceOnly = true;
        if (microphoneState !== 'live') return;
        silentSince ??= clock.now().getTime();
        if (clock.now().getTime() - silentSince < SILENT_MICROPHONE_MS) return;
        silentSince = null;
        restartCapture(MICROPHONE_WENT_SILENT_REASON);
      }),
      helper.on('play.started', (data) => {
        outputWatches.get(data.speech)?.();
        outputWatches.delete(data.speech);
        setOutput('live');
        relayTiming(data.speech, data.audibleFromUptimeNs, null);
      }),
      helper.on('play.finished', (data) => {
        relayTiming(data.speech, null, data.audibleUntilUptimeNs);
        finishSpeech(data.speech, true);
      }),
      helper.on('play.stopped', (data) => {
        relayTiming(data.speech, null, data.audibleUntilUptimeNs);
      }),
      helper.on('capture.stopped', (data) => {
        capturing = false;
        if (data.reason === 'sourceEnded') setMicrophone('off', 'the capture source ended');
      }),
      helper.onConnectionChange((state) => {
        if (state === 'connected') {
          capturing = false;
          voiceCaptureConnected = false;
          void applyHelperState().then(reconcileCapture);
          return;
        }
        capturing = false;
        abandonSpeeches();
      }),
    );
  };

  const subscribeVoice = () => {
    subscriptions.push(
      voice.listen(onVoiceEvent),
      voice.onConnectionChange((state) => {
        if (state === 'connected') {
          void applyVoiceState();
          return;
        }
        voiceCaptureConnected = false;
        speechOpen = false;
        abandonSpeeches();
      }),
    );
  };

  const stopSpeaking = async () => {
    const cut = [...pending];
    const stopped = speakStopSchema.safeParse(await callVoice('speak.stop'));
    await callHelper('play.stop');
    for (const speechId of new Set([...cut, ...(stopped.success ? stopped.data.stopped : [])])) {
      finishSpeech(speechId, false);
    }
  };

  const setSpeechVolume = async (volume: number) => {
    speechVolume = Math.min(1, Math.max(0, volume));
    await callHelper('play.setVolume', { volume: speechVolume });
  };

  const send = (command: VoiceCommand) => {
    switch (command.kind) {
      case 'open_microphone':
        microphoneWanted = true;
        void reconcileCapture();
        return;
      case 'close_microphone':
        microphoneWanted = false;
        if (pushToTalk !== 'none') endPushToTalk('ptt.cancel');
        void reconcileCapture();
        return;
      case 'wake_by_voice':
        wakeEnabled = command.enabled;
        void configureVoice().then(() => callVoice('wake.set', { enabled: command.enabled }));
        return;
      case 'mute':
        muted = command.muted;
        if (muted && pushToTalk !== 'none') endPushToTalk('ptt.cancel');
        void reconcileCapture();
        return;
      case 'speak':
        closeContinuation();
        pending.add(command.speechId);
        void voice
          .command('speak', {
            id: command.speechId,
            text: command.text,
            voice: command.voice,
            ...(command.rate === undefined ? {} : { rate: command.rate }),
          })
          .catch((error: unknown) => {
            warn('speak')(error);
            finishSpeech(command.speechId, false);
          });
        return;
      case 'stop_speaking':
        void stopSpeaking();
        return;
      case 'duck':
        ducked = command.ducked;
        void (ducked ? callHelper('play.duck', { level: DUCK_LEVEL }) : callHelper('play.unduck'));
        return;
      case 'volume':
        void setSpeechVolume(command.volume);
        return;
      case 'talk':
        talk(command.action);
        return;
      case 'ask_microphone':
        personWantsMicrophone();
        return;
      case 'follow_up':
        if (command.seconds === null) {
          closeFollowUp();
          return;
        }
        followUpUntil = clock.now().getTime() + command.seconds * 1000;
        followUpEndOfSpeechMs = command.endOfSpeechMs;
        openFollowUp();
        return;
      case 'tone':
        if (pending.size > 0) return;
        void callHelper('play.tone', { tone: command.tone });
        return;
    }
  };

  return {
    listen: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    send,
    talk,
    listenHealth: (listener) => {
      healthListeners.add(listener);
      return () => {
        healthListeners.delete(listener);
      };
    },
    health: () => ({ microphone: microphoneState, microphoneReason, output: outputState }),
    start: async () => {
      subscribeHelper();
      subscribeVoice();
      await applyHelperState();
      await applyVoiceState();
    },
    showWindow: (window) =>
      callHelper('window.show', {
        url: window.url,
        token: window.token,
        ...(window.mode === undefined ? {} : { mode: window.mode }),
      }),
    hideWindow: () => callHelper('window.hide'),
    setWindowInteractive: (interactive) => callHelper('window.setInteractive', { interactive }),
    setWindowMenu: (items) => callHelper('window.setMenu', { items }),
    listenWindow: (listener) => {
      windowListeners.add(listener);
      return () => {
        windowListeners.delete(listener);
      };
    },
    setSpeechVolume,
    settingsChanged: () => {
      void configureVoice();
    },
    voices: async () => voicesResultSchema.parse(await voice.command('voices.list')).voices,
    installVoice,
    diagnostics: () => ({
      microphoneWanted,
      muted,
      capturing,
      voiceCaptureConnected,
      voiceProcessing,
      pushToTalk,
      pendingSpeeches: [...pending],
      playbackSampleRate,
    }),
    dispose: () => {
      for (const unsubscribe of subscriptions.splice(0)) unsubscribe();
      listeners.clear();
      windowListeners.clear();
      healthListeners.clear();
      clearMicrophoneTimers();
      cancelPermissionWatch?.();
      cancelPermissionWatch = null;
      cancelFollowUpOpen?.();
      cancelWakeWait?.();
      for (const cancel of outputWatches.values()) cancel();
      outputWatches.clear();
    },
  };
}
