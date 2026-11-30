import { assistantViewOf } from '@crowd-control/core';
import type { AssistantAudioDevices } from '@crowd-control/protocol';
import type { WorkspaceManager } from '../workspace-manager.ts';
import type { NativeVoice } from './native-voice.ts';

type DeviceRecorder = Pick<WorkspaceManager, 'snapshot' | 'recordAssistantEvent'>;

export function recordAudioDevices(
  manager: DeviceRecorder,
  audioDevices: AssistantAudioDevices | null,
): void {
  const shown = assistantViewOf(manager.snapshot()).audioDevices;
  if (JSON.stringify(shown) === JSON.stringify(audioDevices)) return;
  manager.recordAssistantEvent({
    type: 'assistant.audio_devices_changed',
    payload: { audioDevices },
  });
}

export function followAudioDevices(
  manager: DeviceRecorder,
  voice: Pick<NativeVoice, 'audioDevices' | 'listenAudioDevices'>,
): () => void {
  recordAudioDevices(manager, voice.audioDevices());
  return voice.listenAudioDevices((audioDevices) => {
    recordAudioDevices(manager, audioDevices);
  });
}
