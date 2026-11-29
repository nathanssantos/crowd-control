import { resolve } from 'node:path';
import type { TerminalSession } from '@crowd-control/protocol';

export interface OpenTerminal<Handle> {
  handle: Handle;
  processId: number | null;
  cwd: string | null;
}

export type TerminalMatch<Handle> =
  | { kind: 'by_process'; handle: Handle }
  | { kind: 'by_folder'; handle: Handle }
  | { kind: 'outside'; directory: string };

const VSCODE_TERM_PROGRAM = 'vscode';

export function processOfSession(session: Pick<TerminalSession, 'pid'>): number | null {
  return session.pid ?? null;
}

export function runsInTheEditor(session: Pick<TerminalSession, 'termProgram'>): boolean {
  return (session.termProgram ?? VSCODE_TERM_PROGRAM) === VSCODE_TERM_PROGRAM;
}

export function terminalOfSession<Handle>(options: {
  session: TerminalSession;
  terminals: readonly OpenTerminal<Handle>[];
  processChain: readonly number[];
}): TerminalMatch<Handle> {
  const { session, terminals, processChain } = options;
  const byProcess = processChain
    .map((pid) => terminals.find((terminal) => terminal.processId === pid))
    .find((terminal) => terminal !== undefined);
  if (byProcess) return { kind: 'by_process', handle: byProcess.handle };
  if (!runsInTheEditor(session)) return { kind: 'outside', directory: session.directory };
  const directory = resolve(session.directory);
  const byFolder = terminals.find(
    (terminal) => terminal.cwd !== null && resolve(terminal.cwd) === directory,
  );
  if (byFolder) return { kind: 'by_folder', handle: byFolder.handle };
  return { kind: 'outside', directory: session.directory };
}

export interface TerminalFolders {
  live: string | null;
  created: string | null;
  workspaceFolder: string | null;
}

export function cwdOfTerminal(folders: TerminalFolders): string | null {
  return folders.live ?? folders.created ?? folders.workspaceFolder;
}

export function outsideMessage(directory: string): string {
  return `Esta sessão não roda num terminal desta janela do VS Code. Ela está em ${directory}.`;
}
