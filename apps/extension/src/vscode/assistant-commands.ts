import type { WorkspaceState } from '@crowd-control/core';
import type { AssistantCommand, EventEnvelope } from '@crowd-control/protocol';
import * as vscode from 'vscode';
import { newSessionCommand } from '../assistant/session-command.ts';
import { pastedText } from '../assistant/terminal-text.ts';
import { windowToAlert } from '../alerts/election.ts';
import type { ServiceActions } from '../service/actions.ts';
import { messageOf } from '../service/service-client.ts';
import { processChain } from '../terminals/process-chain.ts';
import { processOfSession } from '../terminals/match.ts';
import type { TerminalOpenings } from './terminal-openings.ts';
import type { WindowPresence } from './window-presence.ts';

export const ESCAPE = '\u001b';

type OpenSession = Extract<AssistantCommand, { kind: 'open_session' }>;
type OnOpenedTerminal = Extract<
  AssistantCommand,
  { kind: 'type_into_terminal' | 'interrupt_terminal' }
>;
type OpenTerminal = Extract<AssistantCommand, { kind: 'open_terminal' }>;

export interface AssistantCommands {
  onEvent: (event: EventEnvelope) => void;
}

export function startAssistantCommands(options: {
  presence: Pick<WindowPresence, 'windowId' | 'terminalWithShell' | 'records'>;
  workspace: () => WorkspaceState | null;
  openings?: Pick<TerminalOpenings, 'terminal' | 'openFrom'>;
  withService: (act: (actions: ServiceActions) => Promise<void>) => Promise<void>;
  log: vscode.LogOutputChannel;
}): AssistantCommands {
  const { presence, log } = options;

  const finished = async (actions: ServiceActions, commandId: string, failure: string | null) => {
    await actions.finishCommand(commandId, {
      windowId: presence.windowId,
      ok: failure === null,
      message: failure,
    });
  };

  const openSession = async (commandId: string, command: OpenSession) => {
    const elected = windowToAlert(presence.records(), command.directory);
    if (elected !== null && elected !== presence.windowId) return;
    const workspace = options.workspace();
    if (workspace === null) return;
    await options.withService(async (actions) => {
      if (!(await actions.claimCommand(commandId, presence.windowId))) return;
      const session = newSessionCommand(workspace, command);
      if (session.kind === 'unknown_account') {
        await finished(actions, commandId, `Não conheço a conta ${String(command.accountId)}.`);
        return;
      }
      const terminal = vscode.window.createTerminal({ name: session.name, cwd: session.directory });
      terminal.show(false);
      terminal.sendText(session.command, true);
      log.info(`Sessão nova em ${session.directory}.`);
      await finished(actions, commandId, null);
    });
  };

  const openTerminal = async (commandId: string, command: OpenTerminal) => {
    const openings = options.openings;
    if (openings === undefined) return;
    const elected = windowToAlert(presence.records(), command.directory);
    if (elected !== null && elected !== presence.windowId) return;
    await options.withService(async (actions) => {
      if (!(await actions.claimCommand(commandId, presence.windowId))) return;
      const failure = await openings.openFrom(actions, command.terminalId);
      await finished(actions, commandId, failure);
    });
  };

  const onOpenedTerminal = async (commandId: string, command: OnOpenedTerminal) => {
    const terminal = options.openings?.terminal(command.terminalId);
    if (terminal === undefined) return;
    await options.withService(async (actions) => {
      if (!(await actions.claimCommand(commandId, presence.windowId))) return;
      try {
        if (command.kind === 'type_into_terminal') {
          terminal.sendText(pastedText(command.text, { submit: true }), false);
        } else {
          terminal.sendText(ESCAPE, false);
        }
        log.info(`Comando ${command.kind} no terminal ${command.terminalId}.`);
        await finished(actions, commandId, null);
      } catch (error) {
        await finished(actions, commandId, messageOf(error));
      }
    });
  };

  const carryOut = async (
    event: Extract<EventEnvelope, { type: 'assistant.command_requested' }>,
  ) => {
    const { commandId, command } = event.payload;
    if (command.kind === 'open_session') {
      await openSession(commandId, command);
      return;
    }
    if (command.kind === 'type_into_terminal' || command.kind === 'interrupt_terminal') {
      await onOpenedTerminal(commandId, command);
      return;
    }
    if (command.kind === 'open_terminal') {
      await openTerminal(commandId, command);
      return;
    }
    const session = options.workspace()?.terminals[command.sessionId];
    if (!session) return;
    const owned = await presence.terminalWithShell(processChain(processOfSession(session)));
    if (owned === null) return;
    await options.withService(async (actions) => {
      if (!(await actions.claimCommand(commandId, presence.windowId))) return;
      try {
        owned.terminal.show(false);
        if (command.kind === 'type_into_session') {
          owned.terminal.sendText(pastedText(command.text, { submit: true }), false);
        }
        if (command.kind === 'interrupt_session') owned.terminal.sendText(ESCAPE, false);
        log.info(`Comando ${command.kind} na sessão ${command.sessionId}.`);
        await finished(actions, commandId, null);
      } catch (error) {
        await finished(actions, commandId, messageOf(error));
      }
    });
  };

  return {
    onEvent: (event) => {
      if (event.type === 'assistant.command_requested') void carryOut(event);
    },
  };
}
