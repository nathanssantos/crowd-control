import { assistantVoiceSchema } from '@crowd-control/protocol';
import { z } from 'zod';
import { audioDevicesControls, preferredDevicesMayHaveChanged } from './audioDevices.ts';
import { clearMicrophoneTimers } from './capture.ts';
import { applyHelperState, subscribeHelper } from './helperEvents.ts';
import {
  createPipelineContext,
  type PipelineContext,
  VOICE_PROCESSING,
} from './pipelineContext.ts';
import type { PipelineCoreOptions, VoicePipelineController } from './pipelineTypes.ts';
import { talk } from './talk.ts';
import { sendVoiceCommand, setSpeechVolume } from './voiceCommands.ts';
import { applyVoiceState, configureVoice, subscribeVoice } from './voiceEvents.ts';
import { installVoice } from './voiceInstall.ts';
import { diagnoseWake } from './wakeDiagnostics.ts';

export * from './pipelineTypes.ts';

const voicesResultSchema = z.object({ voices: z.array(assistantVoiceSchema) });

type ListenerControls = Pick<
  VoicePipelineController,
  'listen' | 'listenHealth' | 'health' | 'captureFlowing'
>;

function listenerControls(context: PipelineContext): ListenerControls {
  const { listeners, healthListeners, state } = context;
  return {
    listen: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    listenHealth: (listener) => {
      healthListeners.add(listener);
      return () => {
        healthListeners.delete(listener);
      };
    },
    captureFlowing: () => state.capturing,
    health: () => ({
      microphone: state.microphoneState,
      microphoneReason: state.microphoneReason,
      output: state.outputState,
    }),
  };
}

type WindowControls = Pick<
  VoicePipelineController,
  | 'showWindow'
  | 'hideWindow'
  | 'moveWindowToPerson'
  | 'setWindowInteractive'
  | 'setWindowMenu'
  | 'listenWindow'
>;

function windowControls(context: PipelineContext): WindowControls {
  const { callHelper, windowListeners } = context;
  return {
    showWindow: (window) =>
      callHelper('window.show', {
        url: window.url,
        token: window.token,
        ...(window.mode === undefined ? {} : { mode: window.mode }),
      }),
    hideWindow: () => callHelper('window.hide'),
    moveWindowToPerson: () => callHelper('window.followPerson'),
    setWindowInteractive: (interactive) => callHelper('window.setInteractive', { interactive }),
    setWindowMenu: (items) => callHelper('window.setMenu', { items }),
    listenWindow: (listener) => {
      windowListeners.add(listener);
      return () => {
        windowListeners.delete(listener);
      };
    },
  };
}

type VoiceControls = Pick<
  VoicePipelineController,
  'send' | 'talk' | 'setSpeechVolume' | 'settingsChanged' | 'voices' | 'installVoice'
>;

function voiceControls(context: PipelineContext): VoiceControls {
  return {
    send: (command) => {
      sendVoiceCommand(context, command);
    },
    talk: (action) => {
      talk(context, action);
    },
    setSpeechVolume: (volume) => setSpeechVolume(context, volume),
    settingsChanged: () => {
      void configureVoice(context);
      void preferredDevicesMayHaveChanged(context);
    },
    voices: async () =>
      voicesResultSchema.parse(await context.options.voice.command('voices.list')).voices,
    installVoice: (id) => installVoice(context, id),
  };
}

function diagnostics({ state, pending }: PipelineContext): VoicePipelineController['diagnostics'] {
  return () => ({
    microphoneWanted: state.microphoneWanted,
    muted: state.muted,
    capturing: state.capturing,
    voiceCaptureConnected: state.voiceCaptureConnected,
    voiceProcessing: VOICE_PROCESSING,
    pushToTalk: state.pushToTalk,
    pendingSpeeches: [...pending],
    playbackSampleRate: state.playbackSampleRate,
    inputDevice: state.audioDevices?.input?.name ?? null,
    outputDevice: state.audioDevices?.output?.name ?? null,
  });
}

type WakeDiagnosticsControls = Pick<
  VoicePipelineController,
  'diagnoseWake' | 'listenWakeDiagnostics'
>;

function wakeDiagnosticsControls(context: PipelineContext): WakeDiagnosticsControls {
  const { wakeDiagnosticsListeners } = context;
  return {
    diagnoseWake: (enabled) => diagnoseWake(context, enabled),
    listenWakeDiagnostics: (listener) => {
      wakeDiagnosticsListeners.add(listener);
      return () => {
        wakeDiagnosticsListeners.delete(listener);
      };
    },
  };
}

function dispose(context: PipelineContext): void {
  const { state, outputWatches } = context;
  for (const unsubscribe of context.subscriptions.splice(0)) unsubscribe();
  context.listeners.clear();
  context.windowListeners.clear();
  context.healthListeners.clear();
  context.audioDevicesListeners.clear();
  clearMicrophoneTimers(context);
  state.cancelPermissionWatch?.();
  state.cancelPermissionWatch = null;
  state.cancelFollowUpOpen?.();
  state.cancelWakeWait?.();
  for (const cancel of outputWatches.values()) cancel();
  outputWatches.clear();
}

export function createPipelineCore(options: PipelineCoreOptions): VoicePipelineController {
  const context = createPipelineContext(options);
  return {
    ...listenerControls(context),
    ...windowControls(context),
    ...voiceControls(context),
    ...wakeDiagnosticsControls(context),
    ...audioDevicesControls(context),
    start: async () => {
      subscribeHelper(context);
      subscribeVoice(context);
      await applyHelperState(context);
      await applyVoiceState(context);
    },
    diagnostics: diagnostics(context),
    dispose: () => {
      dispose(context);
    },
  };
}
