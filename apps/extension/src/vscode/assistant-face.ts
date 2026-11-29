import { randomBytes } from 'node:crypto';
import {
  assistantChangeNotice,
  effectiveAssistantSettings,
  type WorkspaceState,
} from '@crowd-control/core';
import type { EventEnvelope, TalkAction } from '@crowd-control/protocol';
import * as vscode from 'vscode';
import {
  assistantBar,
  assistantNameOf,
  assistantStatusOf,
  faceButtonAction,
  modeNotice,
  muteNotice,
  restoredPersonaNotice,
  talkRefusal,
  talkRefusedNotice,
  wakeByVoiceNotice,
} from '../assistant/assistant.ts';
import {
  embeddedUrl,
  terminalRequestOf,
  themeOfColorKind,
  webviewHtml,
} from '../screens/screens.ts';
import type { ServiceActions } from '../service/actions.ts';
import { originOf, type ServiceAddress } from '../service/service-client.ts';
import type { TerminalOpenings } from './terminal-openings.ts';

export const ASSISTANT_VIEW = 'crowdControl.assistant';
const FOCUS_VIEW_COMMAND = `${ASSISTANT_VIEW}.focus`;
const BAR_PRIORITY = 1000;

export interface AssistantFaceOptions {
  address: () => ServiceAddress | null;
  workspace: () => WorkspaceState | null;
  withService: (act: (actions: ServiceActions) => Promise<void>) => Promise<void>;
  openings: Pick<TerminalOpenings, 'open' | 'show'>;
  windowId: string;
  log: vscode.LogOutputChannel;
}

export interface AssistantFace {
  render: () => void;
  onEvent: (event: EventEnvelope) => void;
  dispose: () => void;
}

function faceHtml(address: ServiceAddress, title: string): string {
  const origin = originOf(address.port);
  return webviewHtml({
    origin,
    title,
    nonce: randomBytes(16).toString('base64url'),
    frameUrl: embeddedUrl({
      origin,
      screen: { kind: 'assistant' },
      theme: themeOfColorKind(vscode.window.activeColorTheme.kind),
      token: address.token,
    }),
  });
}

export function startAssistantFace(options: AssistantFaceOptions): AssistantFace {
  let view: vscode.WebviewView | null = null;
  let shownAt = '';
  const name = () => assistantNameOf(options.workspace());

  const bar = vscode.window.createStatusBarItem(
    'crowdControl.assistant',
    vscode.StatusBarAlignment.Right,
    BAR_PRIORITY,
  );
  bar.name = 'Crowd Control: assistente';
  bar.command = 'crowdControl.assistant.openFace';
  bar.show();

  const fill = (webview: vscode.Webview) => {
    const address = options.address();
    if (address === null) return;
    webview.html = faceHtml(address, name());
  };

  const render = () => {
    const shown = assistantBar(options.workspace());
    bar.text = shown.text;
    bar.tooltip = shown.tooltip;
    bar.accessibilityInformation = { label: shown.accessibleLabel };
    bar.backgroundColor = shown.alarming
      ? new vscode.ThemeColor('statusBarItem.warningBackground')
      : undefined;
    if (view !== null) view.title = name();
    const address = options.address();
    const at = address === null ? '' : `${String(address.port)}:${address.token}`;
    if (at !== shownAt && address !== null) {
      shownAt = at;
      if (view !== null) fill(view.webview);
      tellWindowFolders();
    }
  };

  const tellWindowFolders = () => {
    const folders = (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath);
    void options.withService((actions) => actions.windowAssistant(folders, options.windowId));
  };

  const openInClaudeCode = () =>
    options.withService(async (actions) => {
      const { terminalId } = await actions.openInClaudeCode();
      await options.openings.open(terminalId);
    });

  const talk = (action: TalkAction) => {
    const refusal = talkRefusal(options.workspace());
    if (refusal !== null) {
      void vscode.window.showWarningMessage(talkRefusedNotice(name(), refusal));
      return Promise.resolve();
    }
    return options.withService((actions) => actions.assistantTalk(action));
  };

  let shownTheme = themeOfColorKind(vscode.window.activeColorTheme.kind);
  const themeChanges = vscode.window.onDidChangeActiveColorTheme((theme) => {
    const next = themeOfColorKind(theme.kind);
    if (next === shownTheme) return;
    shownTheme = next;
    if (view !== null) fill(view.webview);
  });

  const disposables: { dispose: () => unknown }[] = [
    bar,
    themeChanges,
    vscode.window.onDidChangeWindowState((state) => {
      if (state.focused) tellWindowFolders();
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(tellWindowFolders),
    vscode.window.registerWebviewViewProvider(
      ASSISTANT_VIEW,
      {
        resolveWebviewView: (resolved) => {
          view = resolved;
          resolved.webview.options = { enableScripts: true };
          resolved.title = name();
          resolved.webview.onDidReceiveMessage((message: unknown) => {
            const address = options.address();
            const request =
              address === null ? null : terminalRequestOf(message, originOf(address.port));
            if (request === null) {
              options.log.warn('Recusei uma mensagem da cara que não veio da tela do serviço.');
              return;
            }
            if (request.kind === 'open') void options.openings.open(request.terminalId);
            else if (!options.openings.show(request.terminalId)) {
              void vscode.window.showInformationMessage(
                'O terminal da conversa não está nesta janela.',
              );
            }
          });
          resolved.onDidDispose(() => {
            view = null;
          });
          fill(resolved.webview);
        },
      },
      { webviewOptions: { retainContextWhenHidden: true } },
    ),
    vscode.commands.registerCommand('crowdControl.assistant.openFace', async () => {
      tellWindowFolders();
      const action = faceButtonAction(assistantStatusOf(options.workspace()).window);
      if (action.kind === 'focus_view') {
        await vscode.commands.executeCommand(FOCUS_VIEW_COMMAND);
        return;
      }
      await options.withService((actions) => actions.showAssistantWindow(action.visible));
    }),
    vscode.commands.registerCommand('crowdControl.assistant.openInClaudeCode', openInClaudeCode),
    vscode.commands.registerCommand('crowdControl.assistant.talk', () => talk('tap')),
    vscode.commands.registerCommand('crowdControl.assistant.toggleMute', async () => {
      const muted = !assistantStatusOf(options.workspace()).muted;
      await options.withService(async (actions) => {
        await actions.assistantMute(muted);
        void vscode.window.showInformationMessage(muteNotice(name(), muted));
      });
    }),
    vscode.commands.registerCommand('crowdControl.assistant.stop', () =>
      options.withService((actions) => actions.assistantStop()),
    ),
    vscode.commands.registerCommand('crowdControl.assistant.toggleAutonomy', async () => {
      const workspace = options.workspace();
      const next =
        workspace !== null && effectiveAssistantSettings(workspace).autonomy === 'auto'
          ? 'manual'
          : 'auto';
      await options.withService(async (actions) => {
        await actions.setAssistant({ autonomy: next });
        void vscode.window.showInformationMessage(modeNotice(name(), next));
      });
    }),
    vscode.commands.registerCommand('crowdControl.assistant.toggleWakeByVoice', async () => {
      const workspace = options.workspace();
      const on = !(workspace?.settings.assistant?.wakeByVoice ?? false);
      await options.withService(async (actions) => {
        await actions.setAssistant({ wakeByVoice: on });
        void vscode.window.showInformationMessage(wakeByVoiceNotice(name(), on));
      });
    }),
    vscode.commands.registerCommand('crowdControl.assistant.editPersona', () =>
      options.withService(async (actions) => {
        const persona = await actions.assistantPersona();
        const document = await vscode.workspace.openTextDocument(vscode.Uri.file(persona.path));
        await vscode.window.showTextDocument(document, { preview: false });
      }),
    ),
    vscode.commands.registerCommand('crowdControl.assistant.restorePersona', () =>
      options.withService(async (actions) => {
        const restored = await actions.restoreAssistantPersona();
        void vscode.window.showInformationMessage(restoredPersonaNotice(name(), restored.backup));
      }),
    ),
  ];

  render();
  return {
    render,
    onEvent: (event) => {
      if (event.type !== 'assistant.window_assistant_changed') return;
      if (event.payload.windowId !== options.windowId) return;
      const notice = assistantChangeNotice(event.payload.from, event.payload.to);
      if (notice !== null) void vscode.window.showInformationMessage(notice);
    },
    dispose: () => {
      for (const disposable of disposables) disposable.dispose();
    },
  };
}
