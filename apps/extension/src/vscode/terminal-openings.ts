import * as vscode from 'vscode';
import { closeBodyOf, OPENING_SHELL, openingShellArgs } from '../screens/terminal-opening.ts';
import type { ServiceActions } from '../service/actions.ts';
import { messageOf } from '../service/service-client.ts';

export interface TerminalOpenings {
  open: (terminalId: string) => Promise<void>;
  show: (terminalId: string) => boolean;
  terminal: (terminalId: string) => vscode.Terminal | undefined;
  dispose: () => void;
}

export function startTerminalOpenings(options: {
  withService: (act: (actions: ServiceActions) => Promise<void>) => Promise<void>;
  log: vscode.LogOutputChannel;
}): TerminalOpenings {
  const opened = new Map<vscode.Terminal, string>();

  const closing = vscode.window.onDidCloseTerminal((terminal) => {
    const terminalId = opened.get(terminal);
    if (terminalId === undefined) return;
    opened.delete(terminal);
    const body = closeBodyOf(terminal.exitStatus);
    options.log.info(`Terminal ${terminalId} fechou: ${body.end}.`);
    void options.withService((actions) => actions.terminalClosed(terminalId, body));
  });

  return {
    open: (terminalId) =>
      options.withService(async (actions) => {
        const opening = await actions.terminalOpening(terminalId).catch((error: unknown) => {
          options.log.warn(`O serviço não entregou o terminal ${terminalId}: ${messageOf(error)}`);
          return null;
        });
        if (opening === null) return;
        const terminal = vscode.window.createTerminal({
          name: 'Crowd Control',
          cwd: opening.directory,
          shellPath: OPENING_SHELL,
          shellArgs: openingShellArgs(opening.command),
        });
        opened.set(terminal, opening.terminalId);
        terminal.show();
        options.log.info(`Abri o terminal ${opening.terminalId} em ${opening.directory}.`);
      }),
    show: (terminalId) => {
      const terminal = [...opened].find(([, id]) => id === terminalId)?.[0];
      terminal?.show(false);
      return terminal !== undefined;
    },
    terminal: (terminalId) => [...opened].find(([, id]) => id === terminalId)?.[0],
    dispose: () => {
      closing.dispose();
    },
  };
}
