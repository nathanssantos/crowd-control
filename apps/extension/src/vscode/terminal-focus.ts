import type { WorkspaceState } from '@crowd-control/core';
import * as vscode from 'vscode';
import { processChain } from '../terminals/process-chain.ts';
import {
  cwdOfTerminal,
  type OpenTerminal,
  outsideMessage,
  processOfSession,
  terminalOfSession,
} from '../terminals/match.ts';

function pathOf(cwd: string | vscode.Uri | undefined): string | null {
  if (cwd === undefined) return null;
  return typeof cwd === 'string' ? cwd : cwd.fsPath;
}

async function openTerminals(): Promise<OpenTerminal<vscode.Terminal>[]> {
  const workspaceFolder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null;
  return Promise.all(
    vscode.window.terminals.map(async (terminal) => {
      const options = terminal.creationOptions as vscode.TerminalOptions;
      return {
        handle: terminal,
        processId: (await terminal.processId) ?? null,
        cwd: cwdOfTerminal({
          live: terminal.shellIntegration?.cwd?.fsPath ?? null,
          created: pathOf(options.cwd),
          workspaceFolder,
        }),
      };
    }),
  );
}

export interface SessionTerminalRequest {
  terminalId: string;
  workspace: WorkspaceState | null;
  log: vscode.LogOutputChannel;
}

export async function terminalForSession(
  request: SessionTerminalRequest,
): Promise<vscode.Terminal | null> {
  const { terminalId, workspace, log } = request;
  const session = workspace?.terminals[terminalId];
  if (!session) {
    void vscode.window.showInformationMessage('Esta sessão não está mais aberta.');
    return null;
  }
  const match = terminalOfSession({
    session,
    terminals: await openTerminals(),
    processChain: processChain(processOfSession(session)),
  });
  log.info(`Terminal da sessão ${terminalId}: ${match.kind}.`);
  if (match.kind === 'outside') {
    void vscode.window.showInformationMessage(outsideMessage(match.directory));
    return null;
  }
  return match.handle;
}

export async function focusTerminalOf(request: SessionTerminalRequest): Promise<void> {
  const terminal = await terminalForSession(request);
  terminal?.show(false);
}
