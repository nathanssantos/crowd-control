import { randomUUID } from 'node:crypto';
import type { WaitingTerminal, WorkspaceState } from '@crowd-control/core';
import * as vscode from 'vscode';
import { alertKey, GO_TO_TERMINAL, noticeOf, waitsToAnnounce } from '../alerts/new-waits.ts';
import { decideAlert, removeWindowRecord, writeWindowRecord } from '../alerts/window-registry.ts';
import { processIsAlive } from '../service/locate.ts';
import { messageOf } from '../service/service-client.ts';

const HEARTBEAT_MS = 1000 * 30; // 30 s

export interface WindowAlerts {
  observe: (before: WorkspaceState | null, after: WorkspaceState | null) => void;
  dispose: () => void;
}

export function startWindowAlerts(options: {
  dataFolder: () => string;
  log: vscode.LogOutputChannel;
  goToTerminal: (terminalId: string) => Promise<void>;
}): WindowAlerts {
  const { log } = options;
  const windowId = `${String(process.pid)}-${randomUUID().slice(0, 8)}`;
  let focusedAt: string | null = vscode.window.state.focused ? new Date().toISOString() : null;
  let writtenTo: string | null = null;

  const announce = () => {
    const folder = options.dataFolder();
    try {
      if (writtenTo !== null && writtenTo !== folder) removeWindowRecord(writtenTo, windowId);
      writeWindowRecord(folder, {
        windowId,
        pid: process.pid,
        folders: (vscode.workspace.workspaceFolders ?? []).map((each) => each.uri.fsPath),
        focused: vscode.window.state.focused,
        focusedAt,
        seenAt: new Date().toISOString(),
      });
      writtenTo = folder;
    } catch (error) {
      log.warn(`Não consegui gravar o registro desta janela: ${messageOf(error)}`);
    }
  };

  const alert = (session: WaitingTerminal, workspace: WorkspaceState) => {
    const decision = decideAlert({
      dataFolder: options.dataFolder(),
      windowId,
      directory: session.directory,
      key: alertKey(session),
      dependencies: { isAlive: processIsAlive, now: () => new Date() },
    });
    log.info(`Aviso da sessão ${session.id}: ${decision}.`);
    if (decision !== 'show') return;
    void vscode.window
      .showInformationMessage(noticeOf(session, workspace, log), GO_TO_TERMINAL)
      .then((choice) => (choice === GO_TO_TERMINAL ? options.goToTerminal(session.id) : undefined));
  };

  announce();
  const heartbeat = setInterval(announce, HEARTBEAT_MS);
  const subscriptions = [
    vscode.window.onDidChangeWindowState((state) => {
      if (state.focused) focusedAt = new Date().toISOString();
      announce();
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(announce),
  ];

  return {
    observe: (before, after) => {
      const { announce: sessions, silenced } = waitsToAnnounce(before, after);
      if (silenced > 0) log.info(`Avisos desligados: ${String(silenced)} espera(s) sem aviso.`);
      if (after) for (const session of sessions) alert(session, after);
    },
    dispose: () => {
      clearInterval(heartbeat);
      for (const subscription of subscriptions) subscription.dispose();
      if (writtenTo !== null) removeWindowRecord(writtenTo, windowId);
    },
  };
}
