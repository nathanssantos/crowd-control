import type { WorkspaceState } from '@crowd-control/core';
import * as vscode from 'vscode';
import {
  DICTATION_SETTINGS,
  dictationAvailability,
  dictationBlock,
  SPEECH_EXTENSION_ID,
} from '../dictation/availability.ts';
import {
  type Recording,
  recordingAfter,
  type RecordingEvent,
  recordingOf,
  recordingStatus,
  sessionInTerminal,
} from '../dictation/recording.ts';
import { dictationSetup, type SetupOffer } from '../dictation/setup.ts';
import { processChain } from '../terminals/process-chain.ts';
import type { ViewNode } from '../views/view-node.ts';
import type { NodeTree } from './node-tree.ts';
import { terminalForSession } from './terminal-focus.ts';

export const SPEAK_TO_SESSION_COMMAND = 'crowdControl.speakToSession';
export const STOP_SPEAKING_COMMAND = 'crowdControl.stopSpeaking';
export const SPEAK_IN_TERMINAL_COMMAND = 'crowdControl.speakInTerminal';
export const PREPARE_DICTATION_COMMAND = 'crowdControl.prepareDictation';
const START_TERMINAL_DICTATION = 'workbench.action.terminal.startVoice';
const STOP_TERMINAL_DICTATION = 'workbench.action.terminal.stopVoice';
const RECORDING_PRIORITY = 101;
const RECORDING_TICK_MS = 1000 * 30; // 30 s
const ACTIVE_TERMINAL_WAIT_MS = 1000;
const ACTIVE_TERMINAL_POLL_MS = 50;

type SetupItem = vscode.QuickPickItem & { offer?: SetupOffer };

export interface DictationDependencies {
  workspace: () => WorkspaceState | null;
  trees: readonly NodeTree[];
  log: vscode.LogOutputChannel;
}

function availability() {
  const settings = vscode.workspace.getConfiguration();
  return dictationAvailability({
    platform: process.platform,
    arch: process.arch,
    dictationEnabled: settings.get<boolean>(DICTATION_SETTINGS.enabled) !== false,
    speechExtensionInstalled: vscode.extensions.getExtension(SPEECH_EXTENSION_ID) !== undefined,
  });
}

function blocked(): boolean {
  const block = dictationBlock(availability());
  if (block === null) return false;
  if (block.kind === 'disabled') {
    void vscode.window.showInformationMessage(block.message, 'Abrir o ajuste').then((choice) => {
      if (choice)
        void vscode.commands.executeCommand('workbench.action.openSettings', block.setting);
    });
  } else {
    void vscode.window
      .showInformationMessage(block.message, 'Abrir a VS Code Speech')
      .then((choice) => {
        if (choice) void vscode.commands.executeCommand('extension.open', block.extensionId);
      });
  }
  return true;
}

async function becomesActive(terminal: vscode.Terminal): Promise<void> {
  const deadline = Date.now() + ACTIVE_TERMINAL_WAIT_MS;
  while (vscode.window.activeTerminal !== terminal && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, ACTIVE_TERMINAL_POLL_MS));
  }
}

function speakToOf(target: string | ViewNode): string | null {
  if (typeof target === 'string') return target;
  return target.speakTo ?? null;
}

async function applyOffer(offer: SetupOffer): Promise<void> {
  if (offer.kind === 'speech_extension') {
    await vscode.commands.executeCommand('extension.open', offer.extensionId);
    return;
  }
  await vscode.workspace
    .getConfiguration()
    .update(offer.key, offer.value, vscode.ConfigurationTarget.Global);
  void vscode.window.showInformationMessage(`Pronto: ${offer.label.toLowerCase()}.`);
}

export function startDictation(dependencies: DictationDependencies): vscode.Disposable {
  const { log } = dependencies;
  const status = vscode.window.createStatusBarItem(
    'crowdControl.recording',
    vscode.StatusBarAlignment.Left,
    RECORDING_PRIORITY,
  );
  status.name = 'Crowd Control: gravação';
  status.command = STOP_SPEAKING_COMMAND;
  let recording: Recording<vscode.Terminal> | null = null;

  const show = (next: Recording<vscode.Terminal> | null) => {
    recording = next;
    const shown = recordingStatus(next);
    for (const tree of dependencies.trees) tree.markRecording(next?.sessionId ?? null);
    if (shown === null) {
      status.hide();
      return;
    }
    status.text = shown.text;
    status.tooltip = shown.tooltip;
    status.accessibilityInformation = { label: shown.accessibleName };
    status.show();
  };
  const follow = (event: RecordingEvent<vscode.Terminal>) => {
    const next = recordingAfter(recording, event);
    if (next !== recording) show(next);
  };

  const start = async (terminal: vscode.Terminal, sessionId: string | null) => {
    const workspace = dependencies.workspace();
    const session = sessionId === null ? null : (workspace?.terminals[sessionId] ?? null);
    terminal.show(false);
    await becomesActive(terminal);
    await vscode.commands.executeCommand(START_TERMINAL_DICTATION);
    log.info(`Ditado no terminal ${terminal.name}, sessão ${sessionId ?? 'nenhuma'}.`);
    show(recordingOf(terminal, session, workspace, new Date()));
  };

  const tick = setInterval(() => {
    follow({ kind: 'tick', now: new Date() });
  }, RECORDING_TICK_MS);
  tick.unref();

  return vscode.Disposable.from(
    status,
    {
      dispose: () => {
        clearInterval(tick);
      },
    },
    vscode.window.onDidChangeActiveTerminal((terminal) => {
      follow({ kind: 'active_terminal', terminal });
    }),
    vscode.window.onDidCloseTerminal((terminal) => {
      follow({ kind: 'terminal_closed', terminal });
    }),
    vscode.commands.registerCommand(SPEAK_TO_SESSION_COMMAND, async (target: string | ViewNode) => {
      const sessionId = speakToOf(target);
      if (sessionId === null || blocked()) return;
      const terminal = await terminalForSession(sessionId, dependencies.workspace(), log);
      if (terminal) await start(terminal, sessionId);
    }),
    vscode.commands.registerCommand(SPEAK_IN_TERMINAL_COMMAND, async () => {
      const terminal = vscode.window.activeTerminal;
      if (!terminal) {
        void vscode.window.showInformationMessage('Abra um terminal para falar com ele.');
        return;
      }
      if (blocked()) return;
      const session = sessionInTerminal(
        (await terminal.processId) ?? null,
        dependencies.workspace(),
        (pid) => processChain(pid),
      );
      await start(terminal, session?.id ?? null);
    }),
    vscode.commands.registerCommand(STOP_SPEAKING_COMMAND, async () => {
      await vscode.commands.executeCommand(STOP_TERMINAL_DICTATION);
      log.info('Ditado parado.');
      follow({ kind: 'stopped' });
    }),
    vscode.commands.registerCommand(PREPARE_DICTATION_COMMAND, async () => {
      const settings = vscode.workspace.getConfiguration();
      const setup = dictationSetup(availability(), {
        dictationEnabled: settings.get<boolean>(DICTATION_SETTINGS.enabled) !== false,
        language: settings.get<string>(DICTATION_SETTINGS.language) ?? 'auto',
        llmCleanup: settings.get<boolean>(DICTATION_SETTINGS.llmCleanup) === true,
      });
      const offers = setup.offers.map((offer) => ({
        label: offer.label,
        detail: offer.detail,
        offer,
      }));
      const picked = await vscode.window.showQuickPick<SetupItem>(
        [
          { label: 'Estado', kind: vscode.QuickPickItemKind.Separator },
          ...setup.lines.map((line) => ({ label: line })),
          ...(offers.length === 0
            ? []
            : [{ label: 'Ajustar', kind: vscode.QuickPickItemKind.Separator }, ...offers]),
        ],
        { title: 'Preparar o ditado', placeHolder: 'Nada muda sem você escolher um ajuste.' },
      );
      if (picked?.offer) await applyOffer(picked.offer);
    }),
  );
}
