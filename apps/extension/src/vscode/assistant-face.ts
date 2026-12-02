import { randomBytes } from 'node:crypto';
import { effectiveAssistantSettings, type WorkspaceState } from '@crowd-control/core';
import type { TalkAction } from '@crowd-control/protocol';
import * as vscode from 'vscode';
import { frontAfterLeaving, windowHoldingTheFront } from '../alerts/election.ts';
import { createFocusFollower, type FocusFollower } from '../assistant/focus-follower.ts';
import { faceFolderOf, type FocusedTerminal, windowFrontOf } from '../assistant/focused-session.ts';
import {
  assistantBar,
  assistantNameOf,
  assistantStatusOf,
  faceButtonAction,
  modeNotice,
  restoredPersonaNotice,
  type ServiceTold,
  talkRefusal,
  tellsTheServiceNow,
  talkRefusedNotice,
  wakeListeningNotice,
  wakePhraseOf,
  windowFaceTelling,
  workspaceOfWindow,
} from '../assistant/assistant.ts';
import {
  embeddedUrl,
  terminalRequestOf,
  type Theme,
  themeOfColorKind,
  webviewHtml,
} from '../screens/screens.ts';
import { featureOn } from '../features/feature-switches.ts';
import { type ServiceActions, serviceActions } from '../service/actions.ts';
import { originOf, type ServiceAddress } from '../service/service-client.ts';
import { cwdOfTerminal } from '../terminals/match.ts';
import { parentsFromOneTable } from '../terminals/process-chain.ts';
import type { TerminalOpenings } from './terminal-openings.ts';
import type { WindowPresence } from './window-presence.ts';

const ASSISTANT_VIEW = 'crowdControl.assistant';
const FOCUS_VIEW_COMMAND = `${ASSISTANT_VIEW}.focus`;
const BAR_PRIORITY = 1000;

export interface AssistantFaceOptions {
  address: () => ServiceAddress | null;
  workspace: () => WorkspaceState | null;
  withService: (act: (actions: ServiceActions) => Promise<void>) => Promise<void>;
  openings: Pick<TerminalOpenings, 'open' | 'show'>;
  presence: Pick<WindowPresence, 'windowId' | 'records' | 'showFront'>;
  log: vscode.LogOutputChannel;
  screenChanged: () => void;
}

export interface AssistantFace {
  render: () => void;
  faceFolder: () => string | null;
  leave: () => Promise<void>;
  dispose: () => void;
}

function windowFolder(): string | null {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null;
}

type FaceOptions = AssistantFaceOptions & { focus: Pick<FocusFollower, 'session'> };

function faceFolder(focus: Pick<FocusFollower, 'session'>): string | null {
  return faceFolderOf({ windowFolder: windowFolder(), focusedSession: focus.session() });
}

function faceHtml(address: ServiceAddress, view: { title: string; folder: string | null }): string {
  const origin = originOf(address.port);
  const theme = themeOfColorKind(vscode.window.activeColorTheme.kind);
  return webviewHtml({
    origin,
    title: view.title,
    nonce: randomBytes(16).toString('base64url'),
    theme,
    frameUrl: embeddedUrl({
      origin,
      screen: { kind: 'assistant' },
      theme,
      token: address.token,
      faceFolder: view.folder,
    }),
  });
}

interface FaceState {
  view: vscode.WebviewView | null;
  shownAt: string;
  shownTheme: Theme;
  serviceTold: ServiceTold;
}

interface FaceContext {
  options: FaceOptions;
  state: FaceState;
}

function nameOf(options: AssistantFaceOptions): string {
  return assistantNameOf(options.workspace());
}

function createBar(): vscode.StatusBarItem {
  const bar = vscode.window.createStatusBarItem(
    'crowdControl.assistant',
    vscode.StatusBarAlignment.Right,
    BAR_PRIORITY,
  );
  bar.name = 'Crowd Control: assistente';
  bar.command = 'crowdControl.assistant.openFace';
  bar.show();
  return bar;
}

function fill(options: FaceOptions, webview: vscode.Webview): void {
  const address = options.address();
  if (address === null) return;
  webview.html = faceHtml(address, { title: nameOf(options), folder: faceFolder(options.focus) });
}

function frontOfThisWindow(options: FaceOptions) {
  const front = windowFrontOf({
    workspaceFolders: (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath),
    focusedSession: options.focus.session(),
  });
  options.presence.showFront(front);
  return front;
}

function tellWindowFolders(options: FaceOptions): void {
  if (!featureOn(options.workspace(), 'assistant')) return;
  const front = frontOfThisWindow(options);
  void options.withService((actions) => actions.windowAssistant(front));
}

function holdsTheFront(options: FaceOptions): boolean {
  return windowHoldingTheFront(options.presence.records()) === options.presence.windowId;
}

function tellWindowFace(options: FaceOptions): void {
  const folder = faceFolder(options.focus);
  frontOfThisWindow(options);
  const telling = windowFaceTelling({
    focused: vscode.window.state.focused,
    holdsTheFront: holdsTheFront(options),
    folder,
  });
  if (telling === 'claim_the_front') tellWindowFolders(options);
  if (telling === 'place_behind' && folder !== null) {
    void options.withService((actions) => actions.placeWindowFace(folder));
  }
}

function renderFace(context: FaceContext, bar: vscode.StatusBarItem): void {
  const { options, state } = context;
  if (!featureOn(options.workspace(), 'assistant')) {
    bar.hide();
    state.shownAt = '';
    state.serviceTold.told = false;
    return;
  }
  bar.show();
  const shown = assistantBar(options.workspace());
  bar.text = shown.text;
  bar.tooltip = shown.tooltip;
  bar.accessibilityInformation = { label: shown.accessibleLabel };
  bar.backgroundColor = shown.alarming
    ? new vscode.ThemeColor('statusBarItem.warningBackground')
    : undefined;
  if (state.view !== null) state.view.title = nameOf(options);
  const address = options.address();
  const at = address === null ? '' : `${String(address.port)}:${address.token}`;
  if (at !== state.shownAt && address !== null) {
    state.shownAt = at;
    if (state.view !== null) fill(options, state.view.webview);
  }
  if (tellsTheServiceNow(state.serviceTold, address !== null)) tellWindowFace(options);
}

function talk(options: AssistantFaceOptions, action: TalkAction): Promise<void> {
  const refusal = talkRefusal(options.workspace());
  if (refusal !== null) {
    void vscode.window.showWarningMessage(talkRefusedNotice(nameOf(options), refusal));
    return Promise.resolve();
  }
  return options.withService((actions) => actions.assistantTalk(action));
}

function watchTheme(context: FaceContext): vscode.Disposable {
  const { options, state } = context;
  return vscode.window.onDidChangeActiveColorTheme((theme) => {
    const next = themeOfColorKind(theme.kind);
    if (next === state.shownTheme) return;
    state.shownTheme = next;
    if (state.view !== null) fill(options, state.view.webview);
  });
}

function answerFaceMessage(options: AssistantFaceOptions, message: unknown): void {
  const address = options.address();
  const request = address === null ? null : terminalRequestOf(message, originOf(address.port));
  if (request === null) {
    options.log.warn('Recusei uma mensagem da cara que não veio da tela do serviço.');
    return;
  }
  if (request.kind === 'open') void options.openings.open(request.terminalId);
  else if (!options.openings.show(request.terminalId)) {
    void vscode.window.showInformationMessage('O terminal da conversa não está nesta janela.');
  }
}

function provideFaceView(context: FaceContext): vscode.Disposable {
  const { options, state } = context;
  return vscode.window.registerWebviewViewProvider(
    ASSISTANT_VIEW,
    {
      resolveWebviewView: (resolved) => {
        state.view = resolved;
        resolved.webview.options = { enableScripts: true };
        resolved.title = nameOf(options);
        resolved.webview.onDidReceiveMessage((message: unknown) => {
          answerFaceMessage(options, message);
        });
        resolved.onDidDispose(() => {
          state.view = null;
        });
        fill(options, resolved.webview);
      },
    },
    { webviewOptions: { retainContextWhenHidden: true } },
  );
}

function faceWindowCommands(options: FaceOptions): vscode.Disposable[] {
  return [
    vscode.commands.registerCommand('crowdControl.assistant.openFace', async () => {
      tellWindowFolders(options);
      const action = faceButtonAction(assistantStatusOf(options.workspace()).window);
      if (action.kind === 'focus_view') {
        await vscode.commands.executeCommand(FOCUS_VIEW_COMMAND);
        return;
      }
      await options.withService((actions) => actions.showAssistantWindow(action.visible));
    }),
    vscode.commands.registerCommand('crowdControl.assistant.openInClaudeCode', () =>
      options.withService(async (actions) => {
        const { terminalId } = await actions.openInClaudeCode();
        await options.openings.open(terminalId);
      }),
    ),
    vscode.commands.registerCommand('crowdControl.assistant.talk', () => talk(options, 'tap')),
    vscode.commands.registerCommand('crowdControl.assistant.stop', () =>
      options.withService((actions) => actions.assistantStop(faceFolder(options.focus))),
    ),
  ];
}

function nextAutonomy(workspace: WorkspaceState | null): 'auto' | 'manual' {
  return workspace !== null && effectiveAssistantSettings(workspace).autonomy === 'auto'
    ? 'manual'
    : 'auto';
}

function faceSettingCommands(options: AssistantFaceOptions): vscode.Disposable[] {
  return [
    vscode.commands.registerCommand('crowdControl.assistant.toggleAutonomy', async () => {
      const next = nextAutonomy(options.workspace());
      await options.withService(async (actions) => {
        await actions.setAssistant({ autonomy: next });
        void vscode.window.showInformationMessage(modeNotice(nameOf(options), next));
      });
    }),
    vscode.commands.registerCommand('crowdControl.assistant.toggleWakeByVoice', async () => {
      const workspace = options.workspace();
      const on = workspace === null || !effectiveAssistantSettings(workspace).wakeByVoice;
      const notice = wakeListeningNotice({
        name: nameOf(options),
        wakePhrase: wakePhraseOf(workspace),
        on,
      });
      await options.withService(async (actions) => {
        await actions.setAssistant({ wakeByVoice: on });
        void vscode.window.showInformationMessage(notice);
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
        const notice = restoredPersonaNotice(nameOf(options), restored.backup);
        void vscode.window.showInformationMessage(notice);
      }),
    ),
  ];
}

async function focusedTerminal(): Promise<FocusedTerminal | null> {
  const terminal = vscode.window.activeTerminal;
  if (terminal === undefined) return null;
  const created = (terminal.creationOptions as vscode.TerminalOptions).cwd;
  return {
    processId: (await terminal.processId) ?? null,
    cwd: cwdOfTerminal({
      live: terminal.shellIntegration?.cwd?.fsPath ?? null,
      created: typeof created === 'string' ? created : (created?.fsPath ?? null),
      workspaceFolder: windowFolder(),
    }),
  };
}

function followFocus(context: FaceContext): void {
  const { options, state } = context;
  options.log.info(
    `A cara da janela segue ${faceFolder(options.focus) ?? 'a pasta dos projetos'}.`,
  );
  if (state.view !== null) fill(options, state.view.webview);
  options.screenChanged();
  tellWindowFace(options);
}

function faceContextOf(serviceOptions: AssistantFaceOptions, focus: FocusFollower): FaceContext {
  return {
    options: {
      ...serviceOptions,
      focus,
      workspace: () => workspaceOfWindow(serviceOptions.workspace(), faceFolder(focus)),
    },
    state: {
      view: null,
      shownAt: '',
      shownTheme: themeOfColorKind(vscode.window.activeColorTheme.kind),
      serviceTold: { told: false },
    },
  };
}

function watchWindow(context: FaceContext, render: () => void): vscode.Disposable[] {
  const { options } = context;
  return [
    vscode.window.onDidChangeWindowState((state) => {
      if (state.focused) tellWindowFolders(options);
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      if (context.state.view !== null) fill(options, context.state.view.webview);
      render();
      tellWindowFace(options);
    }),
  ];
}

async function handTheFrontOver(options: FaceOptions): Promise<void> {
  const address = options.address();
  if (address === null || !featureOn(options.workspace(), 'assistant')) return;
  const front = frontAfterLeaving(options.presence.records(), options.presence.windowId);
  if (front === null) return;
  await serviceActions(address, fetch)
    .windowAssistant(front)
    .catch((error: unknown) => {
      options.log.warn(`Não consegui passar a frente para outra janela: ${String(error)}`);
    });
}

export function startAssistantFace(serviceOptions: AssistantFaceOptions): AssistantFace {
  const bar = createBar();
  const focus = createFocusFollower({
    focusedTerminal,
    workspace: serviceOptions.workspace,
    parents: parentsFromOneTable,
    focusMoved: () => {
      followFocus(context);
    },
  });
  const context = faceContextOf(serviceOptions, focus);
  const { options } = context;
  const render = () => {
    renderFace(context, bar);
    focus.workspaceChanged();
  };
  const disposables: { dispose: () => unknown }[] = [
    bar,
    focus,
    watchTheme(context),
    vscode.window.onDidChangeActiveTerminal(() => {
      focus.settle();
    }),
    ...watchWindow(context, render),
    provideFaceView(context),
    ...faceWindowCommands(options),
    ...faceSettingCommands(options),
  ];

  render();
  focus.settle();
  return {
    render,
    faceFolder: () => faceFolder(focus),
    leave: () => handTheFrontOver(options),
    dispose: () => {
      for (const disposable of disposables) disposable.dispose();
    },
  };
}
