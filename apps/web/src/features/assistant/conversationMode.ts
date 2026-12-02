import type { Autonomy } from '@crowd-control/protocol';
import { messages } from '../../messages.ts';
import type { AttachedConversation } from './conversationOptions.ts';

const words = messages.assistant;
const AUTOMATIC_PERMISSION_MODES: ReadonlySet<string> = new Set(['auto', 'bypassPermissions']);

export interface ModeShown {
  automatic: boolean;
  label: string;
  tooltip: string;
  heard: string;
  next: Autonomy | null;
}

function assistantModeShown(autonomy: Autonomy): ModeShown {
  const automatic = autonomy === 'auto';
  return {
    automatic,
    label: words.modeLabel(automatic),
    tooltip: words.tooltips.mode(automatic),
    heard: words.modeChanged(automatic),
    next: automatic ? 'manual' : 'auto',
  };
}

function conversationModeShown(permissionMode: string | null): ModeShown {
  const name =
    permissionMode === null
      ? words.notReadYet
      : (words.conversationModes[permissionMode] ?? permissionMode);
  const control = words.conversationModeControl(name);
  return {
    automatic: permissionMode !== null && AUTOMATIC_PERMISSION_MODES.has(permissionMode),
    label: words.readOnlyControl(control, words.conversationModeReadOnly),
    tooltip: words.tooltips.conversationMode(name),
    heard: `${control}.`,
    next: null,
  };
}

export function modeShownOf({
  autonomy,
  attached,
}: {
  autonomy: Autonomy;
  attached: AttachedConversation;
}): ModeShown {
  if (attached === null) return assistantModeShown(autonomy);
  return conversationModeShown(attached.permissionMode ?? null);
}
