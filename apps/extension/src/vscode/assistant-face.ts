import { randomBytes } from 'node:crypto';
import type { WorkspaceState } from '@crowd-control/core';
import type { TalkAction } from '@crowd-control/protocol';
import * as vscode from 'vscode';
import {
  assistantBar,
  assistantNameOf,
  assistantStatusOf,
  faceTarget,
  muteNotice,
  restoredPersonaNotice,
  talkRefusal,
  talkRefusedNotice,
  wakeByVoiceNotice,
} from '../assistant/assistant.ts';
import { embeddedUrl, themeOfColorKind, webviewHtml } from '../screens/screens.ts';
import type { ServiceActions } from '../service/actions.ts';
import { originOf, type ServiceAddress } from '../service/service-client.ts';

export const ASSISTANT_VIEW = 'crowdControl.assistant';
const FACE_PANEL = 'crowdControl.assistantFace';
const BAR_PRIORITY = 1000;
const FLOATING_WINDOW_COMMANDS = [
  'workbench.action.moveEditorToNewWindow',
  'workbench.action.enableWindowAlwaysOnTop',
  'workbench.action.enableCompactAuxiliaryWindow',
] as const;

export interface AssistantFaceOptions {
  address: () => ServiceAddress | null;
  workspace: () => WorkspaceState | null;
  withService: (act: (actions: ServiceActions) => Promise<void>) => Promise<void>;
  log: vscode.LogOutputChannel;
}

export interface AssistantFace {
  render: () => void;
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
  let panel: vscode.WebviewPanel | null = null;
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
    const workspace = options.workspace();
    const shown = assistantBar(workspace);
    bar.text = shown.text;
    bar.tooltip = shown.tooltip;
    bar.accessibilityInformation = { label: shown.accessibleLabel };
    bar.backgroundColor = shown.alarming
      ? new vscode.ThemeColor('statusBarItem.warningBackground')
      : undefined;
    const title = name();
    if (view !== null) view.title = title;
    if (panel !== null) panel.title = title;
    const address = options.address();
    const at = address === null ? '' : `${String(address.port)}:${address.token}`;
    if (at !== shownAt && address !== null) {
      shownAt = at;
      if (view !== null) fill(view.webview);
      if (panel !== null) fill(panel.webview);
    }
  };

  const openFloating = async () => {
    if (panel !== null) {
      panel.reveal(undefined, false);
      return;
    }
    if (options.address() === null) {
      void vscode.window.showWarningMessage('Sem conexão com o serviço do Crowd Control.');
      return;
    }
    const opened = vscode.window.createWebviewPanel(
      FACE_PANEL,
      name(),
      { viewColumn: vscode.ViewColumn.Active, preserveFocus: false },
      { enableScripts: true, retainContextWhenHidden: true },
    );
    panel = opened;
    opened.onDidDispose(() => {
      panel = null;
    });
    fill(opened.webview);
    for (const command of FLOATING_WINDOW_COMMANDS) {
      try {
        await vscode.commands.executeCommand(command);
      } catch (error) {
        options.log.warn(`A janela flutuante não aceitou ${command}: ${String(error)}`);
      }
    }
  };

  const talk = (action: TalkAction) => {
    const refusal = talkRefusal(options.workspace());
    if (refusal !== null) {
      void vscode.window.showWarningMessage(talkRefusedNotice(name(), refusal));
      return Promise.resolve();
    }
    return options.withService((actions) => actions.assistantTalk(action));
  };

  const themeChanges = vscode.window.onDidChangeActiveColorTheme(() => {
    if (view !== null) fill(view.webview);
    if (panel !== null) fill(panel.webview);
  });

  const disposables: { dispose: () => unknown }[] = [
    bar,
    themeChanges,
    vscode.window.registerWebviewViewProvider(
      ASSISTANT_VIEW,
      {
        resolveWebviewView: (resolved) => {
          view = resolved;
          resolved.webview.options = { enableScripts: true };
          resolved.title = name();
          resolved.onDidDispose(() => {
            view = null;
          });
          fill(resolved.webview);
        },
      },
      { webviewOptions: { retainContextWhenHidden: true } },
    ),
    vscode.commands.registerCommand('crowdControl.assistant.openFace', async () => {
      if (faceTarget(view?.visible ?? false) === 'view' && view !== null) {
        view.show(false);
        return;
      }
      await openFloating();
    }),
    vscode.commands.registerCommand('crowdControl.assistant.openFloating', openFloating),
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
    dispose: () => {
      for (const disposable of disposables) disposable.dispose();
      panel?.dispose();
    },
  };
}
