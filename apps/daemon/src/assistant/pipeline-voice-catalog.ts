import type { VoicePipelineController } from '@crowd-control/assistant-voice-pipeline';
import type { AssistantVoice } from '@crowd-control/protocol';
import type { VoiceCatalog } from './voice-catalog.ts';

export type VoicePort = Pick<VoicePipelineController, 'voices' | 'installVoice'>;

export interface PipelineVoiceCatalog extends VoiceCatalog {
  refresh: () => Promise<void>;
}

export function createPipelineVoiceCatalog(
  port: VoicePort,
  changed: () => void = () => undefined,
): PipelineVoiceCatalog {
  let voices: readonly AssistantVoice[] = [];

  const refresh = async () => {
    voices = await port.voices();
    changed();
  };

  return {
    list: () => voices,
    refresh,
    install: async (voiceId) => {
      const result = await port.installVoice(voiceId);
      if (!result.installed) return { kind: 'refused', reason: result.reason };
      await refresh().catch(() => undefined);
      const voice = voices.find((each) => each.id === voiceId);
      if (voice === undefined) return { kind: 'refused', reason: 'unknown_voice' };
      return { kind: 'installed', voice: { ...voice, installed: true } };
    },
  };
}

export function voiceRefusal(voices: readonly AssistantVoice[], voiceId: string): string | null {
  if (voices.length === 0) return null;
  const voice = voices.find((each) => each.id === voiceId);
  if (voice === undefined) return `There is no voice ${voiceId} in the catalogue.`;
  if (!voice.installed) {
    return `The voice ${voice.label} is not installed. Install it first (POST /api/assistant/voices/${voiceId}/install), then choose it.`;
  }
  return null;
}
