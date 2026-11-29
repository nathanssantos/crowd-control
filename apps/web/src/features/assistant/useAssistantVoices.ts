import type { AssistantVoice } from '@crowd-control/protocol';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useApiClient } from '../../panelContext.ts';

const VOICES_QUERY_KEY = ['assistant', 'voices'];

export function useAssistantVoices() {
  const client = useApiClient();
  const queries = useQueryClient();
  const voices = useQuery({
    queryKey: VOICES_QUERY_KEY,
    queryFn: () => client.assistantVoices(),
    retry: false,
  });
  const install = useMutation({
    mutationFn: (voiceId: string) => client.assistantInstallVoice(voiceId),
    onSuccess: (installed) => {
      queries.setQueryData<AssistantVoice[]>(VOICES_QUERY_KEY, (before) =>
        before?.map((each) => (each.id === installed.id ? installed : each)),
      );
    },
  });
  const preview = useMutation({
    mutationFn: ({ voiceId, text }: { voiceId: string; text: string }) =>
      client.assistantPreviewVoice(voiceId, text),
  });
  return { voices: voices.data ?? null, install, preview };
}

type VoiceInstall = ReturnType<typeof useAssistantVoices>['install'];

export interface VoicePick {
  candidates: readonly AssistantVoice[];
  install: VoiceInstall;
  onChoose: (voiceId: string) => void;
}

export function chooseOrInstall({ candidates, install, onChoose }: VoicePick, voiceId: string) {
  const picked = candidates.find((voice) => voice.id === voiceId);
  if (picked === undefined) return;
  if (picked.installed) {
    onChoose(voiceId);
    return;
  }
  install.mutate(voiceId, {
    onSuccess: () => {
      onChoose(voiceId);
    },
  });
}
