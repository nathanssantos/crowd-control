import {
  assistantViewOf,
  assistantViewOfWindow,
  effectiveAssistantSettings,
  type WorkspaceState,
} from '@crowd-control/core';
import {
  type AssistantStatus,
  type Autonomy,
  DEFAULT_ASSISTANT_SETTINGS,
  STARTING_ASSISTANT_STATUS,
  wakePhrasesOf,
} from '@crowd-control/protocol';
import type { AttachedSession } from '../views/sessions.ts';

export type FaceButtonAction = { kind: 'focus_view' } | { kind: 'toggle_window'; visible: boolean };
export type TalkRefusal = 'unavailable' | 'offline';

export interface AssistantBar {
  text: string;
  tooltip: string;
  accessibleLabel: string;
  alarming: boolean;
}

const STATE_WORDS: Record<AssistantStatus['state'], string> = {
  idle: 'pronto',
  listening: 'ouvindo',
  thinking: 'pensando',
  speaking: 'falando',
  waiting: 'espera você',
  muted: 'microfone fechado',
  handed_over: 'no Claude Code',
  unavailable: 'indisponível',
};

export const UNTITLED_PROJECT_CONVERSATION = 'uma conversa nova no projeto';
export const ALSO_IN_CLAUDE_CODE =
  'Também aberta no Claude Code. O que você fala ou digita aparece nos dois lugares.';
const IN_CLAUDE_CODE_ICON = '$(terminal)';
export const CONVERSATION_MODE_CHANGES_IN_CLAUDE_CODE =
  'O modo desta conversa muda no próprio Claude Code, com shift+tab.';

const CLAUDE_CODE_MODE_WORDS: Record<string, string> = {
  default: 'padrão',
  acceptEdits: 'aceitar edições',
  plan: 'plano',
  auto: 'automático',
  bypassPermissions: 'sem permissões',
};

const STATE_ICONS: Record<AssistantStatus['state'], string> = {
  idle: '$(mic)',
  listening: '$(mic-filled)',
  thinking: '$(loading~spin)',
  speaking: '$(unmute)',
  waiting: '$(bell-dot)',
  muted: '$(mute)',
  handed_over: '$(terminal)',
  unavailable: '$(circle-slash)',
};

export function assistantNameOf(workspace: WorkspaceState | null): string {
  return workspace === null
    ? DEFAULT_ASSISTANT_SETTINGS.name
    : effectiveAssistantSettings(workspace).name;
}

export function workspaceOfWindow(
  workspace: WorkspaceState | null,
  folder: string | null,
): WorkspaceState | null {
  if (workspace === null || folder === null) return workspace;
  return { ...workspace, assistant: assistantViewOfWindow(workspace, folder) };
}

export function assistantStatusOf(workspace: WorkspaceState | null): AssistantStatus {
  return workspace === null ? STARTING_ASSISTANT_STATUS : assistantViewOf(workspace).status;
}

export function attachedSessionOf(workspace: WorkspaceState): AttachedSession | null {
  const sessionId = assistantStatusOf(workspace).projectConversation?.sessionId ?? null;
  return sessionId === null ? null : { sessionId, assistantName: assistantNameOf(workspace) };
}

function connectedConversationWords(conversation: AssistantStatus['projectConversation']): string {
  if (conversation === null) return '';
  return ` Conversa ligada: ${conversation.title ?? UNTITLED_PROJECT_CONVERSATION}.`;
}

export function assistantBar(workspace: WorkspaceState | null): AssistantBar {
  const name = assistantNameOf(workspace);
  if (workspace === null) {
    return {
      text: `$(mic) ${name}`,
      tooltip: `${name}: sem conexão com o serviço.`,
      accessibleLabel: `${name}, sem conexão com o serviço`,
      alarming: false,
    };
  }
  const { state, handedOverTo, muted, projectConversation } = assistantStatusOf(workspace);
  const shownState = state === 'idle' && muted ? 'muted' : state;
  const word = STATE_WORDS[shownState];
  const mode =
    projectConversation === null
      ? modeWords(effectiveAssistantSettings(workspace).autonomy)
      : conversationModeWords(projectConversation.permissionMode ?? null);
  const shown = state === 'waiting' ? ` · ${word}` : '';
  const alsoOpen = handedOverTo === null ? '' : ` ${ALSO_IN_CLAUDE_CODE}`;
  const connected = connectedConversationWords(projectConversation);
  const icon = handedOverTo === null ? STATE_ICONS[shownState] : IN_CLAUDE_CODE_ICON;
  return {
    text: `${icon} ${name}${shown}`,
    tooltip: `${name}: ${word}. ${mode}.${connected}${alsoOpen} Clique para abrir a cara.`,
    accessibleLabel: `${name}, ${word}.${connected}${alsoOpen} Abrir a cara.`,
    alarming: state === 'waiting',
  };
}

export function faceButtonAction(window: AssistantStatus['window']): FaceButtonAction {
  return window.available
    ? { kind: 'toggle_window', visible: !window.visible }
    : { kind: 'focus_view' };
}

export function talkRefusal(workspace: WorkspaceState | null): TalkRefusal | null {
  if (workspace === null) return 'offline';
  const status = assistantStatusOf(workspace);
  return status.reason === null ? null : 'unavailable';
}

export function talkRefusedNotice(name: string, refusal: TalkRefusal): string {
  switch (refusal) {
    case 'unavailable':
      return `${name} ainda não está disponível nesta máquina.`;
    case 'offline':
      return 'Sem conexão com o serviço do Crowd Control.';
  }
}

export function modeWords(autonomy: Autonomy): string {
  return autonomy === 'auto' ? 'Modo automático' : 'Modo manual';
}

export type AutonomyToggle =
  { kind: 'changes_in_claude_code' } | { kind: 'switch'; next: Autonomy };

export function autonomyToggleOf(workspace: WorkspaceState | null): AutonomyToggle {
  if (assistantStatusOf(workspace).projectConversation !== null) {
    return { kind: 'changes_in_claude_code' };
  }
  const auto = workspace !== null && effectiveAssistantSettings(workspace).autonomy === 'auto';
  return { kind: 'switch', next: auto ? 'manual' : 'auto' };
}

export function conversationModeWords(permissionMode: string | null): string {
  if (permissionMode === null) return 'Modo do Claude Code ainda não lido';
  return `Modo do Claude Code: ${CLAUDE_CODE_MODE_WORDS[permissionMode] ?? permissionMode}`;
}

export function modeNotice(name: string, autonomy: Autonomy): string {
  return autonomy === 'auto'
    ? `${name} no modo automático: você pede, ele faz, e só para no que é arriscado ou fora do pedido.`
    : `${name} no modo manual: cada ação pede o seu sim.`;
}

export function wakePhraseOf(workspace: WorkspaceState | null): string {
  const settings =
    workspace === null ? DEFAULT_ASSISTANT_SETTINGS : effectiveAssistantSettings(workspace);
  const phrase = wakePhrasesOf(settings)[0] ?? settings.name;
  return phrase.charAt(0).toLocaleUpperCase('pt-BR') + phrase.slice(1);
}

export function wakeListeningNotice(wake: {
  name: string;
  wakePhrase: string;
  on: boolean;
}): string {
  return wake.on
    ? `${wake.name} está escutando o "${wake.wakePhrase}".`
    : `${wake.name} não está escutando: o microfone fica fechado.`;
}

export function restoredPersonaNotice(name: string, backup: string | null): string {
  return backup === null
    ? `A personalidade de ${name} voltou ao padrão.`
    : `A personalidade de ${name} voltou ao padrão. O seu texto ficou em ${backup}.`;
}

export type WindowFaceTelling = 'claim_the_front' | 'place_behind' | 'nothing';

export function windowFaceTelling(window: {
  focused: boolean;
  folder: string | null;
}): WindowFaceTelling {
  if (window.focused) return 'claim_the_front';
  return window.folder === null ? 'nothing' : 'place_behind';
}

export interface ServiceTold {
  told: boolean;
}

export function tellsTheServiceNow(serviceTold: ServiceTold, connected: boolean): boolean {
  if (!connected) {
    serviceTold.told = false;
    return false;
  }
  if (serviceTold.told) return false;
  serviceTold.told = true;
  return true;
}
