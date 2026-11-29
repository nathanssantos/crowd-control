import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import {
  embeddedUrl,
  type Screen,
  screenPath,
  screenTitle,
  terminalAskedBy,
  themeOfColorKind,
  webviewHtml,
} from '../screens/screens.ts';
import { originOf, type ServiceAddress } from '../service/service-client.ts';

export interface ScreenPanels {
  open: (screen: Screen, projectName: string | null) => void;
  dispose: () => void;
}

interface OpenPanel {
  panel: vscode.WebviewPanel;
  screen: Screen;
  title: string;
}

interface ScreenPanelsOptions {
  address: () => ServiceAddress | null;
  openTerminal: (terminalId: string) => Promise<void>;
  onClosed: () => void;
  log: vscode.LogOutputChannel;
}

function renderPanel(options: ScreenPanelsOptions, open: OpenPanel): void {
  const address = options.address();
  if (address === null) return;
  const origin = originOf(address.port);
  open.panel.webview.html = webviewHtml({
    origin,
    title: open.title,
    nonce: randomBytes(16).toString('base64url'),
    frameUrl: embeddedUrl({
      origin,
      screen: open.screen,
      theme: themeOfColorKind(vscode.window.activeColorTheme.kind),
      token: address.token,
    }),
  });
}

function rerenderOnThemeChange(
  options: ScreenPanelsOptions,
  panels: Map<string, OpenPanel>,
): vscode.Disposable {
  let shownTheme = themeOfColorKind(vscode.window.activeColorTheme.kind);
  return vscode.window.onDidChangeActiveColorTheme((theme) => {
    const next = themeOfColorKind(theme.kind);
    if (next === shownTheme) {
      options.log.info(
        'O VS Code avisou uma troca de tema sem trocar o tema; as telas ficaram como estavam.',
      );
      return;
    }
    shownTheme = next;
    for (const open of panels.values()) renderPanel(options, open);
  });
}

function answerPanelMessage(options: ScreenPanelsOptions, message: unknown): void {
  const address = options.address();
  const terminalId = address === null ? null : terminalAskedBy(message, originOf(address.port));
  if (terminalId === null) {
    options.log.warn('Recusei uma mensagem do painel que não veio da tela do serviço.');
    return;
  }
  void options.openTerminal(terminalId);
}

function openPanel(
  options: ScreenPanelsOptions,
  request: { panels: Map<string, OpenPanel>; screen: Screen; projectName: string | null },
): void {
  const { panels, screen, projectName } = request;
  const key = screenPath(screen);
  const existing = panels.get(key);
  if (existing) {
    existing.panel.reveal();
    return;
  }
  if (options.address() === null) {
    void vscode.window.showWarningMessage('Sem conexão com o serviço do Crowd Control.');
    return;
  }
  const title = screenTitle(screen, projectName);
  const panel = vscode.window.createWebviewPanel(
    'crowdControl.screen',
    title,
    vscode.ViewColumn.Active,
    {
      enableScripts: true,
      retainContextWhenHidden: true,
    },
  );
  const open: OpenPanel = { panel, screen, title };
  panels.set(key, open);
  panel.webview.onDidReceiveMessage((message: unknown) => {
    answerPanelMessage(options, message);
  });
  panel.onDidDispose(() => {
    panels.delete(key);
    options.onClosed();
  });
  renderPanel(options, open);
}

export function startScreenPanels(options: ScreenPanelsOptions): ScreenPanels {
  const panels = new Map<string, OpenPanel>();
  const themeChanges = rerenderOnThemeChange(options, panels);
  return {
    open: (screen, projectName) => {
      openPanel(options, { panels, screen, projectName });
    },
    dispose: () => {
      themeChanges.dispose();
      for (const open of panels.values()) open.panel.dispose();
    },
  };
}
