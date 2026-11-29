import type { WorkspaceState } from '@crowd-control/core';
import type { EventEnvelope } from '@crowd-control/protocol';
import * as vscode from 'vscode';
import { dictatingFor, dictationBar } from '../assistant/dictation.ts';
import { pastedText } from '../assistant/terminal-text.ts';
import { sessionInTerminal } from '../dictation/recording.ts';
import type { ServiceActions } from '../service/actions.ts';
import { processChain } from '../terminals/process-chain.ts';
import type { ViewNode } from '../views/view-node.ts';
import type { NodeTree } from './node-tree.ts';
import { terminalForSession } from './terminal-focus.ts';

const SPEAK_TO_SESSION_COMMAND = 'crowdControl.speakToSession';
const STOP_SPEAKING_COMMAND = 'crowdControl.stopSpeaking';
const SPEAK_IN_TERMINAL_COMMAND = 'crowdControl.speakInTerminal';
const DICTATING_CONTEXT = 'crowdControl.dictating';
const RECORDING_PRIORITY = 101;
const TERMINAL_TARGET_PREFIX = 'terminal-';

export interface DictationDependencies {
  workspace: () => WorkspaceState | null;
  trees: readonly NodeTree[];
  withService: (act: (actions: ServiceActions) => Promise<void>) => Promise<void>;
  log: vscode.LogOutputChannel;
}

export interface Dictation {
  render: () => void;
  onEvent: (event: EventEnvelope) => void;
  dispose: () => void;
}

interface Started {
  sessionId: string;
  terminal: vscode.Terminal;
}

function speakToOf(target: string | ViewNode): string | null {
  if (typeof target === 'string') return target;
  return target.speakTo ?? null;
}

export function startDictation(dependencies: DictationDependencies): Dictation {
  const { log } = dependencies;
  const status = vscode.window.createStatusBarItem(
    'crowdControl.recording',
    vscode.StatusBarAlignment.Left,
    RECORDING_PRIORITY,
  );
  status.name = 'Crowd Control: gravação';
  status.command = STOP_SPEAKING_COMMAND;
  let started: Started | null = null;
  let shownFor: string | null | undefined;

  const render = () => {
    const workspace = dependencies.workspace();
    const sessionId = dictatingFor(workspace);
    if (sessionId !== shownFor) {
      shownFor = sessionId;
      for (const tree of dependencies.trees) tree.markRecording(sessionId);
      void vscode.commands.executeCommand('setContext', DICTATING_CONTEXT, sessionId !== null);
    }
    const shown = dictationBar(workspace, new Date());
    if (shown === null) {
      status.hide();
      return;
    }
    status.text = shown.text;
    status.tooltip = shown.tooltip;
    status.accessibilityInformation = { label: shown.accessibleName };
    status.show();
  };

  const start = async (terminal: vscode.Terminal, sessionId: string) => {
    terminal.show(false);
    started = { sessionId, terminal };
    log.info(`Ditado no terminal ${terminal.name}, para ${sessionId}.`);
    await dependencies.withService((actions) => actions.dictate(sessionId, 'tap'));
  };

  const stop = () => {
    const sessionId = started?.sessionId ?? dictatingFor(dependencies.workspace());
    if (sessionId === null) return Promise.resolve();
    log.info('Ditado parado.');
    return dependencies.withService((actions) => actions.dictate(sessionId, 'tap'));
  };

  const subscriptions = [
    status,
    vscode.commands.registerCommand(SPEAK_TO_SESSION_COMMAND, async (target: string | ViewNode) => {
      const sessionId = speakToOf(target);
      if (sessionId === null) return;
      const terminal = await terminalForSession({
        terminalId: sessionId,
        workspace: dependencies.workspace(),
        log,
      });
      if (terminal) await start(terminal, sessionId);
    }),
    vscode.commands.registerCommand(SPEAK_IN_TERMINAL_COMMAND, async () => {
      const terminal = vscode.window.activeTerminal;
      if (!terminal) {
        void vscode.window.showInformationMessage('Abra um terminal para falar com ele.');
        return;
      }
      const processId = (await terminal.processId) ?? null;
      const session = sessionInTerminal({
        terminalProcessId: processId,
        workspace: dependencies.workspace(),
        chainOf: (pid) => processChain(pid),
      });
      await start(terminal, session?.id ?? `${TERMINAL_TARGET_PREFIX}${String(processId)}`);
    }),
    vscode.commands.registerCommand(STOP_SPEAKING_COMMAND, stop),
  ];

  return {
    render,
    onEvent: (event) => {
      if (event.type !== 'assistant.dictation_heard') return;
      if (started?.sessionId !== event.payload.sessionId) return;
      started.terminal.sendText(pastedText(event.payload.text, { submit: false }), false);
      started = null;
    },
    dispose: () => {
      for (const subscription of subscriptions) subscription.dispose();
    },
  };
}
