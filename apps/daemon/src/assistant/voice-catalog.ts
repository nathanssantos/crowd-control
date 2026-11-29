import type { AssistantVoice, VoiceInstallRefusal } from '@crowd-control/protocol';

export type VoiceInstallOutcome =
  { kind: 'installed'; voice: AssistantVoice } | { kind: 'refused'; reason: VoiceInstallRefusal };

export interface VoiceCatalog {
  list: () => readonly AssistantVoice[];
  install: (voiceId: string) => Promise<VoiceInstallOutcome>;
}

const VOICE_FILE_BYTES = 523425;

const LANGUAGE_OF_PREFIX: Record<string, 'pt-BR' | 'en-GB'> = { p: 'pt-BR', b: 'en-GB' };
const ACCENTS = { 'pt-BR': 'Brazilian', 'en-GB': 'British', 'en-US': 'American' } as const;

function voice(id: string, offer: { grade: string | null; installed: boolean }): AssistantVoice {
  const language = LANGUAGE_OF_PREFIX[id.charAt(0)] ?? 'en-US';
  const name = id.split('_')[1] ?? id;
  return {
    id,
    label: `${name.charAt(0).toUpperCase()}${name.slice(1)}`,
    language,
    accent: ACCENTS[language],
    gender: id.charAt(1) === 'f' ? 'female' : 'male',
    grade: offer.grade,
    installed: offer.installed,
    sizeBytes: VOICE_FILE_BYTES,
  };
}

const SCRIPTED_VOICE_THAT_FAILS = 'bf_lily';

export function createScriptedVoiceCatalog(): VoiceCatalog {
  const voices = new Map<string, AssistantVoice>(
    [
      voice('pm_alex', { grade: null, installed: true }),
      voice('pm_santa', { grade: null, installed: true }),
      voice('pf_dora', { grade: null, installed: true }),
      voice('af_heart', { grade: 'A', installed: false }),
      voice('af_bella', { grade: 'A-', installed: false }),
      voice('am_michael', { grade: 'C+', installed: false }),
      voice('bf_emma', { grade: 'B-', installed: false }),
      voice('bm_george', { grade: 'C', installed: false }),
      voice(SCRIPTED_VOICE_THAT_FAILS, { grade: 'D', installed: false }),
    ].map((each) => [each.id, each]),
  );
  return {
    list: () => [...voices.values()],
    install: (voiceId) => {
      const found = voices.get(voiceId);
      if (found === undefined) return Promise.resolve({ kind: 'refused', reason: 'unknown_voice' });
      if (voiceId === SCRIPTED_VOICE_THAT_FAILS) {
        return Promise.resolve({ kind: 'refused', reason: 'tls' });
      }
      const installed = { ...found, installed: true };
      voices.set(voiceId, installed);
      return Promise.resolve({ kind: 'installed', voice: installed });
    },
  };
}
