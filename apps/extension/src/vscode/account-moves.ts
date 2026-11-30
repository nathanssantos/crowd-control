import { accountMoveFor, type AccountMove, type WorkspaceState } from '@crowd-control/core';
import type { TerminalSession } from '@crowd-control/protocol';
import * as vscode from 'vscode';
import {
  continuationOf,
  COPY_COMMAND,
  editorReopenCommand,
  limitKey,
  limitNotice,
  limitStarted,
  moveAction,
  moveKey,
  outsideNotice,
} from '../accounts/moves.ts';
import { type ReopenDependencies, reopenSession } from '../accounts/reopen.ts';
import { claimAlert, decideAlert } from '../alerts/window-registry.ts';
import { processIsAlive } from '../service/locate.ts';
import type { ServiceActions } from '../service/actions.ts';
import { messageOf } from '../service/service-client.ts';
import { processChain } from '../terminals/process-chain.ts';
import type { ShellTerminal, WindowPresence } from './window-presence.ts';

const POLL_MS = 100;

export interface AccountMoves {
  observe: (before: WorkspaceState | null, after: WorkspaceState | null) => void;
}

interface AccountMovesOptions {
  presence: WindowPresence;
  log: vscode.LogOutputChannel;
  workspaceNow: () => WorkspaceState | null;
  withService: (act: (actions: ServiceActions) => Promise<void>) => Promise<void>;
}

interface MoveOfSession {
  session: TerminalSession;
  move: AccountMove;
  workspace: WorkspaceState;
}

function sleepAtLeastAPoll(delayMs: number): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, Math.max(delayMs, POLL_MS));
  });
}

function showOutside({ session, move, workspace }: MoveOfSession): void {
  const target = workspace.accounts[move.toAccountId];
  if (!target) return;
  const notice = outsideNotice({ session, target, workspace });
  void vscode.window.showInformationMessage(notice.text, COPY_COMMAND).then((choice) => {
    if (choice === COPY_COMMAND) void vscode.env.clipboard.writeText(notice.command);
  });
}

function reopenDependencies(
  options: AccountMovesOptions,
  shell: ShellTerminal,
): ReopenDependencies {
  return {
    signal: (pid, signal) => {
      process.kill(pid, signal);
    },
    isAlive: processIsAlive,
    sleep: sleepAtLeastAPoll,
    now: () => new Date(),
    sendText: (text) => {
      shell.terminal.sendText(text, true);
    },
    sessionNow: (sessionId) => options.workspaceNow()?.terminals[sessionId],
    report: (sessionId, change) =>
      options.withService((actions) => actions.reportAccountChange(sessionId, change)),
  };
}

async function reopen(
  options: AccountMovesOptions,
  pending: MoveOfSession & { chain: number[] },
): Promise<void> {
  const { session, move, workspace, chain } = pending;
  const target = workspace.accounts[move.toAccountId];
  const shell = await options.presence.terminalWithShell(chain);
  if (!target || !shell) return;
  shell.terminal.show(true);
  const outcome = await reopenSession(
    {
      session,
      move,
      shellPid: shell.shellPid,
      command: editorReopenCommand(session.id, target),
      continuation: continuationOf(session, move),
    },
    reopenDependencies(options, shell),
  );
  options.log.info(`Troca de conta da sessão ${session.id}: ${outcome}.`);
  if (outcome !== 'reopened') {
    void vscode.window.showWarningMessage(
      `Não consegui reabrir a sessão na outra conta (${outcome}). Ela está em ${session.directory}.`,
    );
  }
}

async function consider(
  context: { options: AccountMovesOptions; handled: Set<string> },
  pending: MoveOfSession,
): Promise<void> {
  const { presence, log } = context.options;
  const { session, move } = pending;
  const key = moveKey(session, move);
  const chain = processChain(session.pid ?? null);
  await presence.announce();
  const action = moveAction({
    session,
    move,
    records: presence.records(),
    windowId: presence.windowId,
    processChain: chain,
  });
  if (action === 'wait' || action === 'another_window') return;
  context.handled.add(key);
  if (!claimAlert({ dataFolder: presence.dataFolder(), key, now: new Date() })) return;
  log.info(`Troca de conta da sessão ${session.id}: ${action}.`);
  if (action === 'notify_outside') {
    showOutside(pending);
    return;
  }
  await reopen(context.options, { ...pending, chain });
}

function announceTheLimit(
  options: AccountMovesOptions,
  change: { before: WorkspaceState | null; after: WorkspaceState | null },
): void {
  const { presence, log } = options;
  const every = limitStarted({ ...change, now: new Date() });
  if (every === null) return;
  const decision = decideAlert({
    dataFolder: presence.dataFolder(),
    windowId: presence.windowId,
    directory: '',
    key: limitKey(every),
    dependencies: { isAlive: processIsAlive, now: () => new Date() },
  });
  log.info(`Todas as contas no limite: ${decision}.`);
  if (decision === 'show') {
    void vscode.window.showWarningMessage(limitNotice(every, { now: new Date() }));
  }
}

export function startAccountMoves(options: AccountMovesOptions): AccountMoves {
  const { log } = options;
  const handled = new Set<string>();
  const inFlight = new Set<string>();
  return {
    observe: (before, after) => {
      announceTheLimit(options, { before, after });
      if (after === null) return;
      const now = new Date();
      for (const session of Object.values(after.terminals)) {
        if (inFlight.has(session.id)) continue;
        const move = accountMoveFor(after, { session, now });
        if (move === null || handled.has(moveKey(session, move))) continue;
        inFlight.add(session.id);
        void consider({ options, handled }, { session, move, workspace: after })
          .catch((error: unknown) => {
            log.error(`Troca de conta da sessão ${session.id} falhou: ${messageOf(error)}`);
          })
          .finally(() => {
            inFlight.delete(session.id);
          });
      }
    },
  };
}
