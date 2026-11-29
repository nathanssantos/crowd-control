import type { WaitingTerminal, WorkspaceState } from '@crowd-control/core';
import * as vscode from 'vscode';
import { alertKey, GO_TO_TERMINAL, noticeOf, waitsToAnnounce } from '../alerts/new-waits.ts';
import { decideAlert } from '../alerts/window-registry.ts';
import { processIsAlive } from '../service/locate.ts';
import type { WindowPresence } from './window-presence.ts';

export interface WindowAlerts {
  observe: (before: WorkspaceState | null, after: WorkspaceState | null) => void;
}

export function startWindowAlerts(options: {
  presence: WindowPresence;
  log: vscode.LogOutputChannel;
  goToTerminal: (terminalId: string) => Promise<void>;
}): WindowAlerts {
  const { log, presence } = options;

  const alert = (session: WaitingTerminal, workspace: WorkspaceState) => {
    const decision = decideAlert({
      dataFolder: presence.dataFolder(),
      windowId: presence.windowId,
      directory: session.directory,
      key: alertKey(session),
      dependencies: { isAlive: processIsAlive, now: () => new Date() },
    });
    log.info(`Aviso da sessão ${session.id}: ${decision}.`);
    if (decision !== 'show') return;
    void vscode.window
      .showInformationMessage(noticeOf({ session, workspace, log }), GO_TO_TERMINAL)
      .then((choice) => (choice === GO_TO_TERMINAL ? options.goToTerminal(session.id) : undefined));
  };

  return {
    observe: (before, after) => {
      const { announce: sessions, silenced } = waitsToAnnounce(before, after);
      if (silenced > 0) log.info(`Avisos desligados: ${String(silenced)} espera(s) sem aviso.`);
      if (after) for (const session of sessions) alert(session, after);
    },
  };
}
