import type { MicrophoneUtterance } from '@crowd-control/assistant-runtime';

export interface AudioInputProcess {
  pid: number;
  bundleId: string | null;
  executable: string | null;
}

export interface VoiceUtterance {
  id: string;
  text: string;
  audioEndAt: number;
  overlappedOwnSpeech: boolean;
}

export function isoFromEpochMs(epochMs: number): string {
  return new Date(epochMs).toISOString();
}

export function holderOf(processes: readonly AudioInputProcess[]): string | null {
  const [first] = [...processes].sort((left, right) => left.pid - right.pid);
  if (first === undefined) return null;
  if (first.bundleId !== null) return first.bundleId;
  if (first.executable !== null) return first.executable.split('/').pop() ?? first.executable;
  return `pid ${String(first.pid)}`;
}

export function utteranceFrom(utterance: VoiceUtterance): MicrophoneUtterance {
  return {
    id: utterance.id,
    text: utterance.text,
    capturedAt: isoFromEpochMs(utterance.audioEndAt),
    source: 'microphone',
    overlapsAssistantSpeech: utterance.overlappedOwnSpeech,
  };
}
