import { assistantViewOf } from '@crowd-control/core';
import { type IdentityPatch, type SettingsBody } from '@crowd-control/protocol';
import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';
import { useApiClient, usePanelStore } from '../../panelContext.ts';

export interface SaveOptions {
  onSaved?: () => void;
}

export interface SettingsSaver {
  save: (body: SettingsBody, options?: SaveOptions) => void;
  saving: boolean;
  failed: boolean;
  error: unknown;
}

const IDENTITY_KEYS = ['name', 'wakePhrases', 'voice', 'color', 'model'] as const;

function splitIdentity(
  body: SettingsBody,
  declared: ReadonlySet<string>,
): {
  identity: IdentityPatch | null;
  rest: SettingsBody | null;
} {
  const { assistant, ...others } = body;
  if (assistant === undefined) return { identity: null, rest: body };
  const identity: Record<string, unknown> = {};
  const stored: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(assistant)) {
    if ((IDENTITY_KEYS as readonly string[]).includes(key) && declared.has(key)) {
      identity[key] = value;
    } else stored[key] = value;
  }
  const keepsStored = Object.keys(stored).length > 0 || Object.keys(others).length > 0;
  return {
    identity: Object.keys(identity).length > 0 ? identity : null,
    rest: keepsStored
      ? { ...others, ...(Object.keys(stored).length > 0 ? { assistant: stored } : {}) }
      : null,
  };
}

export function useSaveSettings(onSaved?: (body: SettingsBody) => void): SettingsSaver {
  const client = useApiClient();
  const identityInFile = usePanelStore(
    (state) => assistantViewOf(state.workspace).persona?.identity,
  );
  const requestInFlight = useRef(false);
  const saving = useMutation({
    mutationFn: async (body: SettingsBody) => {
      const { identity, rest } = splitIdentity(body, new Set(Object.keys(identityInFile ?? {})));
      if (identity !== null) await client.changeAssistantIdentity(identity);
      if (rest !== null) await client.updateSettings(rest);
    },
    onSuccess: (_settings, body) => {
      onSaved?.(body);
    },
    onSettled: () => {
      requestInFlight.current = false;
    },
  });

  const save = (body: SettingsBody, options: SaveOptions = {}) => {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    saving.mutate(body, { onSuccess: () => options.onSaved?.() });
  };

  return { save, saving: saving.isPending, failed: saving.isError, error: saving.error };
}
