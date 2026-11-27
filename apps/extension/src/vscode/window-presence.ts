import { randomUUID } from 'node:crypto';
import * as vscode from 'vscode';
import type { WindowRecord } from '../alerts/election.ts';
import {
  currentWindows,
  removeWindowRecord,
  writeWindowRecord,
} from '../alerts/window-registry.ts';
import { processIsAlive } from '../service/locate.ts';
import { messageOf } from '../service/service-client.ts';

const HEARTBEAT_MS = 1000 * 30; // 30 s

export interface WindowPresence {
  windowId: string;
  dataFolder: () => string;
  records: () => WindowRecord[];
  announce: () => Promise<void>;
  terminalWithShell: (processChain: readonly number[]) => Promise<ShellTerminal | null>;
  dispose: () => void;
}

export interface ShellTerminal {
  terminal: vscode.Terminal;
  shellPid: number;
}

async function shellsOfThisWindow(): Promise<ShellTerminal[]> {
  const found = await Promise.all(
    vscode.window.terminals.map(async (terminal) => ({
      terminal,
      shellPid: (await terminal.processId) ?? null,
    })),
  );
  return found.filter((each): each is ShellTerminal => each.shellPid !== null);
}

export function startWindowPresence(options: {
  dataFolder: () => string;
  log: vscode.LogOutputChannel;
}): WindowPresence {
  const { log, dataFolder } = options;
  const windowId = `${String(process.pid)}-${randomUUID().slice(0, 8)}`;
  let focusedAt: string | null = vscode.window.state.focused ? new Date().toISOString() : null;
  let writtenTo: string | null = null;

  const announce = async () => {
    const folder = dataFolder();
    try {
      const terminalPids = (await shellsOfThisWindow()).map((each) => each.shellPid);
      if (writtenTo !== null && writtenTo !== folder) removeWindowRecord(writtenTo, windowId);
      writeWindowRecord(folder, {
        windowId,
        pid: process.pid,
        folders: (vscode.workspace.workspaceFolders ?? []).map((each) => each.uri.fsPath),
        focused: vscode.window.state.focused,
        focusedAt,
        seenAt: new Date().toISOString(),
        terminalPids,
      });
      writtenTo = folder;
    } catch (error) {
      log.warn(`Não consegui gravar o registro desta janela: ${messageOf(error)}`);
    }
  };
  const announceLater = () => {
    void announce();
  };

  announceLater();
  const heartbeat = setInterval(announceLater, HEARTBEAT_MS);
  const subscriptions = [
    vscode.window.onDidChangeWindowState((state) => {
      if (state.focused) focusedAt = new Date().toISOString();
      announceLater();
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(announceLater),
    vscode.window.onDidOpenTerminal(announceLater),
    vscode.window.onDidCloseTerminal(announceLater),
  ];

  return {
    windowId,
    dataFolder,
    announce,
    records: () => currentWindows(dataFolder(), { isAlive: processIsAlive, now: () => new Date() }),
    terminalWithShell: async (processChain) => {
      const shells = await shellsOfThisWindow();
      for (const pid of processChain) {
        const found = shells.find((each) => each.shellPid === pid);
        if (found) return found;
      }
      return null;
    },
    dispose: () => {
      clearInterval(heartbeat);
      for (const subscription of subscriptions) subscription.dispose();
      if (writtenTo !== null) removeWindowRecord(writtenTo, windowId);
    },
  };
}
