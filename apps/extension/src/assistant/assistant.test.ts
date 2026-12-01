import { emptyWorkspace, type WorkspaceState } from '@crowd-control/core';
import {
  type AssistantStatus,
  DEFAULT_ASSISTANT_SETTINGS,
  NO_WINDOW,
  STARTING_ASSISTANT_STATUS,
} from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import {
  ALSO_IN_CLAUDE_CODE,
  assistantBar,
  attachedSessionOf,
  UNTITLED_PROJECT_CONVERSATION,
  autonomyToggleOf,
  conversationModeWords,
  modeNotice,
  modeWords,
  assistantNameOf,
  faceButtonAction,
  restoredPersonaNotice,
  talkRefusal,
  talkRefusedNotice,
  tellsTheServiceNow,
  wakeListeningNotice,
  wakePhraseOf,
  windowFaceTelling,
  workspaceOfWindow,
  assistantStatusOf,
} from './assistant.ts';

const NAME = 'Case';

function workspaceWith(status: Partial<AssistantStatus>, name = NAME): WorkspaceState {
  const base = emptyWorkspace();
  return {
    ...base,
    settings: { ...base.settings, assistant: { ...DEFAULT_ASSISTANT_SETTINGS, name } },
    assistant: {
      status: { ...STARTING_ASSISTANT_STATUS, state: 'idle', reason: null, ...status },
      captions: [],
      persona: null,
      items: [],
      projectVoice: null,
      audioDevices: null,
      front: null,
      windows: {},
    },
  };
}

describe('the assistant in the editor', () => {
  it('goes by the name in the settings of the service, and by the default before it connects', () => {
    expect(assistantNameOf(workspaceWith({}))).toBe(NAME);
    expect(assistantNameOf(null)).toBe(DEFAULT_ASSISTANT_SETTINGS.name);
  });

  it('the status bar button carries the name and the state', () => {
    expect(assistantBar(workspaceWith({}))).toEqual({
      text: '$(mic) Case',
      tooltip: 'Case: pronto. Modo automático. Clique para abrir a cara.',
      accessibleLabel: 'Case, pronto. Abrir a cara.',
      alarming: false,
    });
  });

  it('at rest with the microphone closed the button shows the closed microphone, without standing out', () => {
    expect(assistantBar(workspaceWith({ state: 'idle', muted: true }))).toEqual({
      text: '$(mute) Case',
      tooltip: 'Case: microfone fechado. Modo automático. Clique para abrir a cara.',
      accessibleLabel: 'Case, microfone fechado. Abrir a cara.',
      alarming: false,
    });
  });

  it('speaking with the microphone closed still shows that it speaks', () => {
    expect(assistantBar(workspaceWith({ state: 'speaking', muted: true })).text).toBe(
      '$(unmute) Case',
    );
  });

  it('waiting for the person stands out too', () => {
    expect(assistantBar(workspaceWith({ state: 'waiting' }))).toMatchObject({
      text: '$(bell-dot) Case · espera você',
      alarming: true,
    });
  });

  it('a renamed assistant changes the button', () => {
    expect(assistantBar(workspaceWith({ state: 'speaking' }, 'Plex')).text).toBe('$(unmute) Plex');
  });

  it('without the service the button says so', () => {
    expect(assistantBar(null)).toMatchObject({
      tooltip: `${DEFAULT_ASSISTANT_SETTINGS.name}: sem conexão com o serviço.`,
      alarming: false,
    });
  });

  it('the button shows or hides the native window when the helper has one, and focuses the view when not', () => {
    expect(faceButtonAction({ ...NO_WINDOW, available: false, visible: false })).toEqual({
      kind: 'focus_view',
    });
    expect(faceButtonAction({ ...NO_WINDOW, available: true, visible: false })).toEqual({
      kind: 'toggle_window',
      visible: true,
    });
    expect(faceButtonAction({ ...NO_WINDOW, available: true, visible: true })).toEqual({
      kind: 'toggle_window',
      visible: false,
    });
  });

  it('also open in Claude Code, the button says so in the words of the face', () => {
    const bar = assistantBar(workspaceWith({ state: 'idle', handedOverTo: 't' }));
    expect(bar.text).toBe('$(terminal) Case');
    expect(bar.tooltip).toBe(
      `Case: pronto. Modo automático. ${ALSO_IN_CLAUDE_CODE} Clique para abrir a cara.`,
    );
    expect(bar.accessibleLabel).toBe(`Case, pronto. ${ALSO_IN_CLAUDE_CODE} Abrir a cara.`);
    expect(ALSO_IN_CLAUDE_CODE).toBe(
      'Também aberta no Claude Code. O que você fala ou digita aparece nos dois lugares.',
    );
  });

  it('the status bar names the conversation the voice is connected to, in the tooltip and the accessible name', () => {
    const connected = {
      folder: '/dev/web-port',
      sessionId: 'main-thread',
      terminalId: null,
      origin: 'running' as const,
      title: 'Fila de PRs do web-port',
      canType: true,
    };
    const bar = assistantBar(workspaceWith({ projectConversation: connected }));
    expect(bar.tooltip).toBe(
      'Case: pronto. Modo do Claude Code ainda não lido. Conversa ligada: Fila de PRs do web-port. Clique para abrir a cara.',
    );
    expect(bar.accessibleLabel).toBe(
      'Case, pronto. Conversa ligada: Fila de PRs do web-port. Abrir a cara.',
    );
    expect(bar.text).toBe('$(mic) Case');
    const untitled = assistantBar(
      workspaceWith({ projectConversation: { ...connected, title: null } }),
    );
    expect(untitled.accessibleLabel).toBe(
      `Case, pronto. Conversa ligada: ${UNTITLED_PROJECT_CONVERSATION}. Abrir a cara.`,
    );
  });

  it('names the attached session with the configured assistant name, and none without a known session', () => {
    const attached = {
      folder: '/dev/loja',
      sessionId: 'session-7',
      terminalId: null,
      origin: 'running' as const,
      title: null,
      canType: true,
    };
    expect(attachedSessionOf(workspaceWith({ projectConversation: attached }, 'Nina'))).toEqual({
      sessionId: 'session-7',
      assistantName: 'Nina',
    });
    expect(
      attachedSessionOf(
        workspaceWith({ projectConversation: { ...attached, sessionId: null, origin: 'opened' } }),
      ),
    ).toBeNull();
    expect(attachedSessionOf(workspaceWith({ projectConversation: null }))).toBeNull();
  });

  it('talking is refused only when unavailable or without the service, never for a closed microphone, and the notice uses the name', () => {
    expect(talkRefusal(workspaceWith({}))).toBeNull();
    expect(talkRefusal(workspaceWith({ muted: true }))).toBeNull();
    expect(talkRefusal(workspaceWith({ state: 'unavailable', reason: 'no_brain' }))).toBe(
      'unavailable',
    );
    expect(talkRefusal(null)).toBe('offline');
    expect(talkRefusedNotice(NAME, 'unavailable')).toBe(
      'Case ainda não está disponível nesta máquina.',
    );
    expect(talkRefusedNotice(NAME, 'offline')).toBe('Sem conexão com o serviço do Crowd Control.');
  });

  it('the notices carry the configured name', () => {
    expect(wakeListeningNotice({ name: NAME, wakePhrase: 'Ei Case', on: true })).toBe(
      'Case está escutando o "Ei Case".',
    );
    expect(wakeListeningNotice({ name: NAME, wakePhrase: 'Ei Case', on: false })).toBe(
      'Case não está escutando: o microfone fica fechado.',
    );
    expect(restoredPersonaNotice(NAME, null)).toBe('A personalidade de Case voltou ao padrão.');
    expect(restoredPersonaNotice(NAME, '/b.md')).toBe(
      'A personalidade de Case voltou ao padrão. O seu texto ficou em /b.md.',
    );
  });
});

describe('the wake phrase of the notices', () => {
  it('is built from the configured name and the first wake phrase, and from the default before it connects', () => {
    expect(wakePhraseOf(workspaceWith({}, 'Plex'))).toBe('Ei Plex');
    expect(wakePhraseOf(null)).toBe(`Ei ${DEFAULT_ASSISTANT_SETTINGS.name}`);
  });
});

describe('the mode of the assistant', () => {
  it('names each mode and says what it means', () => {
    expect(modeWords('manual')).toBe('Modo manual');
    expect(modeWords('auto')).toBe('Modo automático');
    expect(modeNotice('Case', 'manual')).toBe('Case no modo manual: cada ação pede o seu sim.');
    expect(modeNotice('Case', 'auto')).toContain('modo automático');
  });

  it("with a conversation attached, the status bar tooltip carries that conversation's Claude Code mode, not the assistant's", () => {
    const workspace = workspaceWith({
      projectConversation: {
        folder: '/dev/web-port',
        sessionId: 'main-thread',
        terminalId: null,
        origin: 'running',
        title: 'Fila de PRs',
        canType: true,
        permissionMode: 'auto',
      },
    });
    const manual = {
      ...workspace,
      settings: {
        ...workspace.settings,
        assistant: { ...DEFAULT_ASSISTANT_SETTINGS, name: 'Case', autonomy: 'manual' as const },
      },
    };
    expect(assistantBar(manual).tooltip).toBe(
      'Case: pronto. Modo do Claude Code: automático. Conversa ligada: Fila de PRs. Clique para abrir a cara.',
    );
    expect(conversationModeWords('plan')).toBe('Modo do Claude Code: plano');
    expect(conversationModeWords('dontAsk')).toBe('Modo do Claude Code: dontAsk');
  });

  it("the mode command switches the assistant's own mode, and with a conversation attached it changes nothing and points to Claude Code", () => {
    expect(autonomyToggleOf(null)).toEqual({ kind: 'switch', next: 'auto' });
    expect(autonomyToggleOf(workspaceWith({}))).toEqual({ kind: 'switch', next: 'manual' });
    expect(
      autonomyToggleOf(
        workspaceWith({
          projectConversation: {
            folder: '/dev/web-port',
            sessionId: 'main-thread',
            terminalId: null,
            origin: 'running',
            title: null,
            canType: true,
            permissionMode: 'auto',
          },
        }),
      ),
    ).toEqual({ kind: 'changes_in_claude_code' });
  });

  it('the status bar tooltip carries the manual mode when the person chose it', () => {
    const workspace = workspaceWith({ state: 'idle' });
    const manual = {
      ...workspace,
      settings: {
        ...workspace.settings,
        assistant: { ...DEFAULT_ASSISTANT_SETTINGS, name: 'Case', autonomy: 'manual' as const },
      },
    };
    expect(assistantBar(manual).tooltip).toBe(
      'Case: pronto. Modo manual. Clique para abrir a cara.',
    );
  });
});

describe('the assistant of each VS Code window', () => {
  const SHOP = '/dev/shop';

  it('the bar of a window shows the state of the face of its folder, not the window in front', () => {
    const base = workspaceWith({ state: 'listening' });
    const workspace: WorkspaceState = {
      ...base,
      assistant: {
        ...base.assistant!,
        windows: {
          [SHOP]: {
            status: { ...STARTING_ASSISTANT_STATUS, state: 'thinking', reason: null },
            captions: [],
            projectVoice: null,
          },
        },
      },
    };
    expect(assistantStatusOf(workspaceOfWindow(workspace, SHOP)).state).toBe('thinking');
    expect(assistantStatusOf(workspaceOfWindow(workspace, null)).state).toBe('listening');
  });

  it('a window whose face the service has not started yet rests, and never listens', () => {
    const workspace = workspaceWith({ state: 'listening', microphoneOpen: true });
    expect(assistantStatusOf(workspaceOfWindow(workspace, SHOP))).toMatchObject({
      state: 'idle',
      microphoneOpen: false,
    });
  });

  it('only the focused window claims the front; a window behind with a folder places its face, and one without a folder tells nothing', () => {
    expect(windowFaceTelling({ focused: true, folder: SHOP })).toBe('claim_the_front');
    expect(windowFaceTelling({ focused: true, folder: null })).toBe('claim_the_front');
    expect(windowFaceTelling({ focused: false, folder: SHOP })).toBe('place_behind');
    expect(windowFaceTelling({ focused: false, folder: null })).toBe('nothing');
  });

  it('the window tells the service once per connection, and again after the service comes back', () => {
    const serviceTold = { told: false };
    expect(tellsTheServiceNow(serviceTold, true)).toBe(true);
    expect(tellsTheServiceNow(serviceTold, true)).toBe(false);
    expect(tellsTheServiceNow(serviceTold, false)).toBe(false);
    expect(tellsTheServiceNow(serviceTold, true)).toBe(true);
  });
});
