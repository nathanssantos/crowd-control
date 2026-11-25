import type { SettingsBody } from '@crowd-control/protocol';
import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';
import { useApiClient } from '../../panelContext.ts';

export interface SettingsSaver {
  save: (body: SettingsBody) => void;
  saving: boolean;
  failed: boolean;
  error: unknown;
}

export function useSaveSettings(onSaved?: (body: SettingsBody) => void): SettingsSaver {
  const client = useApiClient();
  const requestInFlight = useRef(false);
  const saving = useMutation({
    mutationFn: (body: SettingsBody) => client.updateSettings(body),
    onSuccess: (_settings, body) => {
      onSaved?.(body);
    },
    onSettled: () => {
      requestInFlight.current = false;
    },
  });

  const save = (body: SettingsBody) => {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    saving.mutate(body);
  };

  return { save, saving: saving.isPending, failed: saving.isError, error: saving.error };
}
