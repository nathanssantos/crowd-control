import { assistantViewOf } from '@crowd-control/core';
import {
  type AssistantSettings,
  type IdentityPatch,
  type SettingsBody,
  type WorkspaceSettings,
  assistantSettingsOf,
} from '@crowd-control/protocol';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useApiClient, usePanelStore } from '../../panelContext.ts';

export interface SaveOptions {
  onSaved?: () => void;
}

export interface SettingsSaver {
  save: (body: SettingsBody, options?: SaveOptions) => void;
  chosen: SettingsBody;
  saving: boolean;
  failed: boolean;
  error: unknown;
}

interface Choice {
  body: SettingsBody;
  echoedByEvent: number | null;
}

interface SettingsRequest {
  body: SettingsBody;
  identity: IdentityPatch | null;
  choice: Choice | null;
}

const IDENTITY_KEYS = ['name', 'wakePhrases', 'voice', 'color', 'model'] as const;
const SETTINGS_SAVES_IN_ORDER = { id: 'settings' };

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

function withLaterBody(earlier: SettingsBody, later: SettingsBody): SettingsBody {
  const { assistant, features, ...others } = later;
  return {
    ...earlier,
    ...others,
    ...(assistant === undefined ? {} : { assistant: { ...earlier.assistant, ...assistant } }),
    ...(features === undefined ? {} : { features: { ...earlier.features, ...features } }),
  };
}

function notEchoedYet(choice: Choice, lastEventId: number): boolean {
  return choice.echoedByEvent === null || choice.echoedByEvent > lastEventId;
}

export function withChosenAssistant(
  settings: AssistantSettings,
  chosen: SettingsBody,
): AssistantSettings {
  return chosen.assistant === undefined ? settings : { ...settings, ...chosen.assistant };
}

export function withChosenSettings(
  settings: WorkspaceSettings,
  chosen: SettingsBody,
): WorkspaceSettings {
  if (Object.keys(chosen).length === 0) return settings;
  const { assistant, features, ...others } = chosen;
  return {
    ...settings,
    ...others,
    ...(assistant === undefined
      ? {}
      : { assistant: withChosenAssistant(assistantSettingsOf(settings), chosen) }),
    ...(features === undefined ? {} : { features: { ...settings.features, ...features } }),
  };
}

export function useSaveSettings(onSaved?: (body: SettingsBody) => void): SettingsSaver {
  const client = useApiClient();
  const identityInFile = usePanelStore(
    (state) => assistantViewOf(state.workspace).persona?.identity,
  );
  const [choices, setChoices] = useState<readonly Choice[]>([]);
  const firstNotEchoed = usePanelStore((state) =>
    choices.findIndex((choice) => notEchoedYet(choice, state.workspace.lastEventId)),
  );
  const shownChoices = firstNotEchoed === -1 ? [] : choices.slice(firstNotEchoed);
  const saving = useMutation({
    scope: SETTINGS_SAVES_IN_ORDER,
    mutationFn: async ({ identity, choice }: SettingsRequest) => {
      if (identity !== null) await client.changeAssistantIdentity(identity);
      if (choice === null) return null;
      return (await client.updateSettings(choice.body)).lastEventId;
    },
    onSuccess: (lastEventId, { body, choice }) => {
      if (choice !== null && lastEventId !== null) {
        setChoices((all) =>
          all.map((each) => (each === choice ? { ...each, echoedByEvent: lastEventId } : each)),
        );
      }
      onSaved?.(body);
    },
    onError: (_error, { choice }) => {
      setChoices((all) => all.filter((each) => each !== choice));
    },
  });

  const save = (body: SettingsBody, options: SaveOptions = {}) => {
    const { identity, rest } = splitIdentity(body, new Set(Object.keys(identityInFile ?? {})));
    const choice: Choice | null = rest === null ? null : { body: rest, echoedByEvent: null };
    const echoed = new Set(firstNotEchoed === -1 ? choices : choices.slice(0, firstNotEchoed));
    setChoices((all) => [
      ...all.filter((each) => !echoed.has(each)),
      ...(choice === null ? [] : [choice]),
    ]);
    saving.mutate({ body, identity, choice }, { onSuccess: () => options.onSaved?.() });
  };

  return {
    save,
    chosen: shownChoices.map((choice) => choice.body).reduce(withLaterBody, {}),
    saving: saving.isPending,
    failed: saving.isError,
    error: saving.error,
  };
}
