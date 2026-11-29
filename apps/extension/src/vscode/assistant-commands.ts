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

const ESCAPE = '\u001b';

type OpenSession = Extract<AssistantCommand, { kind: 'open_session' }>;
type OnOpenedTerminal = Extract<
  AssistantCommand,
  { kind: 'type_into_terminal' | 'interrupt_terminal' }
>;
type OpenTerminal = Extract<AssistantCommand, { kind: 'open_terminal' }>;

export interface AssistantCommands {
  onEvent: (event: EventEnvelope) => void;
}

type OnSession = Extract<AssistantCommand, { sessionId: string }>;

interface AssistantCommandsOptions {
  presence: Pick<WindowPresence, 'windowId' | 'terminalWithShell' | 'records'>;
  workspace: () => WorkspaceState | null;
  openings?: Pick<TerminalOpenings, 'terminal' | 'openFrom'>;
  withService: (act: (actions: ServiceActions) => Promise<void>) => Promise<void>;
  log: vscode.LogOutputChannel;
}

interface Requested<Command> {
  commandId: string;
  command: Command;
}

async function finished(
  actions: ServiceActions,
  result: { windowId: string; commandId: string; failure: string | null },
): Promise<void> {
  await actions.finishCommand(result.commandId, {
    windowId: result.windowId,
    ok: result.failure === null,
    message: result.failure,
  });
}

function electedElsewhere(options: AssistantCommandsOptions, directory: string): boolean {
  const { presence } = options;
  const elected = windowToAlert(presence.records(), directory);
  return elected !== null && elected !== presence.windowId;
}

async function openSession(
  options: AssistantCommandsOptions,
  { commandId, command }: Requested<OpenSession>,
): Promise<void> {
  const { windowId } = options.presence;
  if (electedElsewhere(options, command.directory)) return;
  const workspace = options.workspace();
  if (workspace === null) return;
  await options.withService(async (actions) => {
    if (!(await actions.claimCommand(commandId, windowId))) return;
    const session = newSessionCommand(workspace, command);
    if (session.kind === 'unknown_account') {
      const failure = `Não conheço a conta ${String(command.accountId)}.`;
      await finished(actions, { windowId, commandId, failure });
      return;
    }
    const terminal = vscode.window.createTerminal({ name: session.name, cwd: session.directory });
    terminal.show(false);
    terminal.sendText(session.command, true);
    options.log.info(`Sessão nova em ${session.directory}.`);
    await finished(actions, { windowId, commandId, failure: null });
  });
}

async function openTerminal(
  options: AssistantCommandsOptions,
  { commandId, command }: Requested<OpenTerminal>,
): Promise<void> {
  const { windowId } = options.presence;
  const openings = options.openings;
  if (openings === undefined) return;
  if (electedElsewhere(options, command.directory)) return;
  await options.withService(async (actions) => {
    if (!(await actions.claimCommand(commandId, windowId))) return;
    const failure = await openings.openFrom(actions, command.terminalId);
    await finished(actions, { windowId, commandId, failure });
  });
}

async function onOpenedTerminal(
  options: AssistantCommandsOptions,
  { commandId, command }: Requested<OnOpenedTerminal>,
): Promise<void> {
  const { windowId } = options.presence;
  const terminal = options.openings?.terminal(command.terminalId);
  if (terminal === undefined) return;
  await options.withService(async (actions) => {
    if (!(await actions.claimCommand(commandId, windowId))) return;
    try {
      if (command.kind === 'type_into_terminal') {
        terminal.sendText(pastedText(command.text, { submit: true }), false);
      } else {
        terminal.sendText(ESCAPE, false);
      }
      options.log.info(`Comando ${command.kind} no terminal ${command.terminalId}.`);
      await finished(actions, { windowId, commandId, failure: null });
    } catch (error) {
      await finished(actions, { windowId, commandId, failure: messageOf(error) });
    }
  });
}

async function onSession(
  options: AssistantCommandsOptions,
  { commandId, command }: Requested<OnSession>,
): Promise<void> {
  const { presence } = options;
  const { windowId } = presence;
  const session = options.workspace()?.terminals[command.sessionId];
  if (!session) return;
  const owned = await presence.terminalWithShell(processChain(processOfSession(session)));
  if (owned === null) return;
  await options.withService(async (actions) => {
    if (!(await actions.claimCommand(commandId, windowId))) return;
    try {
      owned.terminal.show(false);
      if (command.kind === 'type_into_session') {
        owned.terminal.sendText(pastedText(command.text, { submit: true }), false);
      }
      if (command.kind === 'interrupt_session') owned.terminal.sendText(ESCAPE, false);
      options.log.info(`Comando ${command.kind} na sessão ${command.sessionId}.`);
      await finished(actions, { windowId, commandId, failure: null });
    } catch (error) {
      await finished(actions, { windowId, commandId, failure: messageOf(error) });
    }
  });
}

async function carryOut(
  options: AssistantCommandsOptions,
  event: Extract<EventEnvelope, { type: 'assistant.command_requested' }>,
): Promise<void> {
  const { commandId, command } = event.payload;
  if (command.kind === 'open_session') {
    await openSession(options, { commandId, command });
    return;
  }
  if (command.kind === 'type_into_terminal' || command.kind === 'interrupt_terminal') {
    await onOpenedTerminal(options, { commandId, command });
    return;
  }
  if (command.kind === 'open_terminal') {
    await openTerminal(options, { commandId, command });
    return;
  }
  await onSession(options, { commandId, command });
}

export function startAssistantCommands(options: AssistantCommandsOptions): AssistantCommands {
  return {
    onEvent: (event) => {
      if (event.type === 'assistant.command_requested') void carryOut(options, event);
    },
  };
}
