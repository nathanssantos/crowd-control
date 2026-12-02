import { randomUUID } from 'node:crypto';
import * as vscode from 'vscode';
import type { RecordedFront, WindowRecord } from '../alerts/election.ts';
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
  showFront: (front: RecordedFront) => void;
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

async function terminalWithShellIn(processChain: readonly number[]): Promise<ShellTerminal | null> {
  const shells = await shellsOfThisWindow();
  for (const pid of processChain) {
    const found = shells.find((each) => each.shellPid === pid);
    if (found) return found;
  }
  return null;
}

interface PresenceOptions {
  dataFolder: () => string;
  log: vscode.LogOutputChannel;
}

interface PresenceState {
  windowId: string;
  focusedAt: string | null;
  writtenTo: string | null;
  front: RecordedFront | null;
}

async function announceWindow(state: PresenceState, options: PresenceOptions): Promise<void> {
  const { windowId } = state;
  const folder = options.dataFolder();
  try {
    const terminalPids = (await shellsOfThisWindow()).map((each) => each.shellPid);
    if (state.writtenTo !== null && state.writtenTo !== folder) {
      removeWindowRecord(state.writtenTo, windowId);
    }
    writeWindowRecord(folder, {
      windowId,
      pid: process.pid,
      folders: (vscode.workspace.workspaceFolders ?? []).map((each) => each.uri.fsPath),
      focused: vscode.window.state.focused,
      focusedAt: state.focusedAt,
      seenAt: new Date().toISOString(),
      terminalPids,
      front: state.front,
    });
    state.writtenTo = folder;
  } catch (error) {
    options.log.warn(`Não consegui gravar o registro desta janela: ${messageOf(error)}`);
  }
}

export function startWindowPresence(options: PresenceOptions): WindowPresence {
  const { dataFolder } = options;
  const presence: PresenceState = {
    windowId: `${String(process.pid)}-${randomUUID().slice(0, 8)}`,
    focusedAt: vscode.window.state.focused ? new Date().toISOString() : null,
    writtenTo: null,
    front: null,
  };
  const { windowId } = presence;
  const announce = () => announceWindow(presence, options);
  const announceLater = () => {
    void announce();
  };

  announceLater();
  const heartbeat = setInterval(announceLater, HEARTBEAT_MS);
  const subscriptions = [
    vscode.window.onDidChangeWindowState((state) => {
      if (state.focused) presence.focusedAt = new Date().toISOString();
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
    showFront: (front) => {
      if (JSON.stringify(front) === JSON.stringify(presence.front)) return;
      presence.front = front;
      announceLater();
    },
    records: () => currentWindows(dataFolder(), { isAlive: processIsAlive, now: () => new Date() }),
    terminalWithShell: terminalWithShellIn,
    dispose: () => {
      clearInterval(heartbeat);
      for (const subscription of subscriptions) subscription.dispose();
      if (presence.writtenTo !== null) removeWindowRecord(presence.writtenTo, windowId);
    },
  };
}
