import type { AssistantVoice, VoiceInstallRefusal } from '@crowd-control/protocol';

export type VoiceInstallOutcome =
  { kind: 'installed'; voice: AssistantVoice } | { kind: 'refused'; reason: VoiceInstallRefusal };

export interface VoiceCatalog {
  list: () => readonly AssistantVoice[];
  install: (voiceId: string) => Promise<VoiceInstallOutcome>;
}

const VOICE_FILE_BYTES = 523425;

function voice(id: string, grade: string | null, installed: boolean): AssistantVoice {
  const language = id.startsWith('p') ? 'pt-BR' : id.startsWith('b') ? 'en-GB' : 'en-US';
  const accents = { 'pt-BR': 'Brazilian', 'en-GB': 'British', 'en-US': 'American' } as const;
  const name = id.split('_')[1] ?? id;
  return {
    id,
    label: `${name.charAt(0).toUpperCase()}${name.slice(1)}`,
    language,
    accent: accents[language],
    gender: id.charAt(1) === 'f' ? 'female' : 'male',
    grade,
    installed,
    sizeBytes: VOICE_FILE_BYTES,
  };
}

export const SCRIPTED_VOICE_THAT_FAILS = 'bf_lily';

export function createScriptedVoiceCatalog(): VoiceCatalog {
  const voices = new Map<string, AssistantVoice>(
    [
      voice('pm_alex', null, true),
      voice('pm_santa', null, true),
      voice('pf_dora', null, true),
      voice('af_heart', 'A', false),
      voice('af_bella', 'A-', false),
      voice('am_michael', 'C+', false),
      voice('bf_emma', 'B-', false),
      voice('bm_george', 'C', false),
      voice(SCRIPTED_VOICE_THAT_FAILS, 'D', false),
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
