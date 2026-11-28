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
import type {
  RuntimeClock,
  VoiceCommand,
  VoiceEvent,
  VoicePipeline,
} from '@crowd-control/assistant-runtime';
import { holderOf, isoFromEpochMs, utteranceFrom } from './mapping.ts';
import {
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

export interface VoicePipelineController extends VoicePipeline {
  start: () => Promise<void>;
  showWindow: (window: ShowWindow) => Promise<WindowState | undefined>;
  hideWindow: () => Promise<WindowState | undefined>;
  setWindowInteractive: (interactive: boolean) => Promise<WindowState | undefined>;
  setWindowMenu: (items: WindowMenuEntry[]) => Promise<WindowState | undefined>;
  listenWindow: (listener: (event: WindowEvent) => void) => () => void;
  setSpeechVolume: (volume: number) => Promise<void>;
  settingsChanged: () => void;
  diagnostics: () => PipelineDiagnostics;
  dispose: () => void;
}

export const DUCK_LEVEL = 0.3;
export const TAP_MS = 350;
export const TAP_LISTEN_MS = 1000 * 8; // 8 s
export const CONVERSATION_IDLE_MS = 1000 * 8; // 8 s

export function createPipelineCore(options: PipelineCoreOptions): VoicePipelineController {
  const { helper, voice, clock, logger } = options;
  const listeners = new Set<(event: VoiceEvent) => void>();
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
  let voiceProcessing = false;
  let pushToTalk: 'none' | 'hold' | 'tap' = 'none';
  let pressedAt = 0;
  let speechOpen = false;
  let holder: string | null = null;
  let playbackSampleRate = 16_000;
  let configured = '';
  let captureChain: Promise<void> = Promise.resolve();
  let cancelTap: (() => void) | null = null;
  let cancelIdle: (() => void) | null = null;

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

  const reconcileCapture = () => {
    captureChain = captureChain.then(async () => {
      const wanted = captureWanted();
      if (wanted && !capturing && voiceCaptureConnected) {
        const started = await helper
          .command('capture.start', { voiceProcessing })
          .then(() => true)
          .catch((error: unknown) => {
            const alreadyRunning = (error as { code?: string }).code === 'capture.alreadyRunning';
            if (!alreadyRunning) warn('capture.start')(error);
            return alreadyRunning;
          });
        capturing = started;
      } else if (!wanted && capturing) {
        await callHelper('capture.stop');
        capturing = false;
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
    };
    const signature = JSON.stringify(body);
    if (!force && signature === configured) return Promise.resolve();
    configured = signature;
    return callVoice('configure', body).then(() => undefined);
  };

  const setVoiceProcessing = (enabled: boolean) => {
    if (voiceProcessing === enabled) return;
    voiceProcessing = enabled;
    void callHelper('capture.setVoiceProcessing', { voiceProcessing: enabled });
    void configureVoice();
  };

  const conversationIdleCheck = () => {
    cancelIdle?.();
    cancelIdle = clock.after(CONVERSATION_IDLE_MS, () => {
      cancelIdle = null;
      if (pending.size === 0 && !speechOpen && pushToTalk === 'none') setVoiceProcessing(false);
    });
  };

  const finishSpeech = (speechId: string, completed: boolean) => {
    if (!pending.delete(speechId)) return;
    emit({ kind: 'spoken', speechId, completed });
    if (pending.size === 0) conversationIdleCheck();
  };

  const abandonSpeeches = () => {
    for (const speechId of [...pending]) finishSpeech(speechId, false);
  };

  const closeTap = (command: 'ptt.close' | 'ptt.cancel') => {
    cancelTap?.();
    cancelTap = null;
    pushToTalk = 'none';
    void callVoice(command);
    void reconcileCapture();
    conversationIdleCheck();
  };

  const pressed = () => {
    emit({ kind: 'push_to_talk', pressed: true });
    openPushToTalk();
  };

  const openPushToTalk = () => {
    if (muted) return;
    if (pushToTalk === 'tap') closeTap('ptt.cancel');
    pushToTalk = 'hold';
    pressedAt = clock.now().getTime();
    void callVoice('ptt.open', { glossary: options.settings().glossary });
    void reconcileCapture();
  };

  const released = () => {
    emit({ kind: 'push_to_talk', pressed: false });
    releasePushToTalk();
  };

  const releasePushToTalk = () => {
    if (pushToTalk !== 'hold') return;
    if (clock.now().getTime() - pressedAt < TAP_MS) {
      pushToTalk = 'tap';
      cancelTap = clock.after(TAP_LISTEN_MS, () => {
        cancelTap = null;
        if (pushToTalk === 'tap') closeTap('ptt.cancel');
      });
      return;
    }
    closeTap('ptt.close');
  };

  const speechStarted = (audioAt: number, overlapsAssistant: boolean) => {
    if (speechOpen) return;
    speechOpen = true;
    cancelIdle?.();
    emit({ kind: 'speech_started', at: isoFromEpochMs(audioAt), overlapsAssistant });
  };

  const onVoiceEvent = (event: VoiceProcessEvent) => {
    switch (event.name) {
      case 'audio.capture':
        voiceCaptureConnected = event.data.connected;
        if (!event.data.connected) capturing = false;
        void reconcileCapture();
        return;
      case 'wake':
        emit({
          kind: 'wake',
          phrase: event.data.phrase,
          at: isoFromEpochMs(event.data.audioEndAt ?? event.at),
        });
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
        if (pushToTalk === 'tap') closeTap('ptt.close');
        else conversationIdleCheck();
        return;
      case 'utterance':
        emit({ kind: 'utterance', utterance: utteranceFrom(event.data) });
        return;
      case 'speak.finished':
        if (event.data.reason !== 'done') finishSpeech(event.data.id, false);
        return;
      case 'error':
        if (event.data.speechId !== undefined) finishSpeech(event.data.speechId, false);
        return;
      case 'speak.started':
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
    if (pushToTalk !== 'none') {
      cancelTap?.();
      cancelTap = null;
      pushToTalk = 'none';
    }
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
        emit({ kind: 'levels', input: data.input, output: data.output });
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
      helper.on('play.started', (data) => {
        relayTiming(data.speech, data.audibleFromUptimeNs, null);
      }),
      helper.on('play.finished', (data) => {
        relayTiming(data.speech, null, data.audibleUntilUptimeNs);
        finishSpeech(data.speech, true);
      }),
      helper.on('play.stopped', (data) => {
        relayTiming(data.speech, null, data.audibleUntilUptimeNs);
      }),
      helper.on('capture.stopped', () => {
        capturing = false;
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
        if (pushToTalk !== 'none') closeTap('ptt.cancel');
        void reconcileCapture();
        return;
      case 'wake_by_voice':
        wakeEnabled = command.enabled;
        void configureVoice().then(() => callVoice('wake.set', { enabled: command.enabled }));
        return;
      case 'mute':
        muted = command.muted;
        if (muted && pushToTalk !== 'none') closeTap('ptt.cancel');
        void reconcileCapture();
        return;
      case 'speak':
        pending.add(command.speechId);
        cancelIdle?.();
        setVoiceProcessing(true);
        void voice
          .command('speak', { id: command.speechId, text: command.text, voice: command.voice })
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
        if (command.action === 'release') {
          releasePushToTalk();
        } else if (command.action === 'press') {
          openPushToTalk();
        } else if (pushToTalk === 'none') {
          openPushToTalk();
          releasePushToTalk();
        } else {
          closeTap('ptt.close');
        }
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
      cancelTap?.();
      cancelIdle?.();
      listeners.clear();
      windowListeners.clear();
    },
  };
}
