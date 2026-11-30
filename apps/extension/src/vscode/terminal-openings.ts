import * as vscode from 'vscode';
import { closeBodyOf, OPENING_PROGRAM, openingArguments } from '../screens/terminal-opening.ts';
import type { ServiceActions } from '../service/actions.ts';
import { messageOf } from '../service/service-client.ts';

export interface TerminalOpenings {
  open: (terminalId: string) => Promise<void>;
  openFrom: (actions: ServiceActions, terminalId: string) => Promise<string | null>;
  show: (terminalId: string) => boolean;
  terminal: (terminalId: string) => vscode.Terminal | undefined;
  dispose: () => void;
}

interface TerminalOpeningsOptions {
  withService: (act: (actions: ServiceActions) => Promise<void>) => Promise<void>;
  log: vscode.LogOutputChannel;
}

type OpenedTerminals = Map<vscode.Terminal, string>;

function terminalOf(opened: OpenedTerminals, terminalId: string): vscode.Terminal | undefined {
  return [...opened].find(([, id]) => id === terminalId)?.[0];
}

function reportClosing(
  opened: OpenedTerminals,
  options: TerminalOpeningsOptions,
): vscode.Disposable {
  return vscode.window.onDidCloseTerminal((terminal) => {
    const terminalId = opened.get(terminal);
    if (terminalId === undefined) return;
    opened.delete(terminal);
    const body = closeBodyOf(terminal.exitStatus);
    options.log.info(`Terminal ${terminalId} fechou: ${body.end}.`);
    void options.withService((actions) => actions.terminalClosed(terminalId, body));
  });
}

export function startTerminalOpenings(options: TerminalOpeningsOptions): TerminalOpenings {
  const opened: OpenedTerminals = new Map();
  const closing = reportClosing(opened, options);

  const openFrom = async (actions: ServiceActions, terminalId: string): Promise<string | null> => {
    const opening = await actions
      .terminalOpening(terminalId)
      .then((found) => ({ found, failure: '' }))
      .catch((error: unknown) => ({ found: null, failure: messageOf(error) }));
    if (opening.found === null) {
      options.log.warn(`O serviço não entregou o terminal ${terminalId}: ${opening.failure}`);
      return opening.failure;
    }
    const { found } = opening;
    const terminal = vscode.window.createTerminal({
      name: 'Crowd Control',
      cwd: found.directory,
      shellPath: OPENING_PROGRAM,
      shellArgs: openingArguments(found.command),
    });
    opened.set(terminal, found.terminalId);
    terminal.show();
    options.log.info(`Abri o terminal ${found.terminalId} em ${found.directory}.`);
    return null;
  };

  return {
    open: (terminalId) =>
      options.withService(async (actions) => {
        await openFrom(actions, terminalId);
      }),
    openFrom,
    show: (terminalId) => {
      const terminal = terminalOf(opened, terminalId);
      terminal?.show(false);
      return terminal !== undefined;
    },
    terminal: (terminalId) => terminalOf(opened, terminalId),
    dispose: () => {
      closing.dispose();
    },
  };
}
