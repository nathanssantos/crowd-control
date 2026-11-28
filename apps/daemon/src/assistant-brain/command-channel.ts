import {
  type AssistantCommand,
  COMMAND_DEADLINE_MS,
  type CommandOutcome,
  type CommandResultBody,
  type DomainEvent,
  ROOT_ASSISTANT_ID,
} from '@crowd-control/protocol';

export interface CommandResult {
  outcome: CommandOutcome;
  message: string | null;
}

export interface CommandChannel {
  run: (command: AssistantCommand) => Promise<CommandResult>;
}

export interface EventCommandChannel extends CommandChannel {
  claim: (commandId: string, windowId: string) => boolean;
  finish: (commandId: string, result: CommandResultBody) => boolean;
}

export type After = (delayMs: number, task: () => void) => () => void;

export interface EventCommandChannelOptions {
  record: (event: DomainEvent) => void;
  newId: () => string;
  now: () => Date;
  after?: After;
  deadlineMs?: number;
}

interface Pending {
  claimedBy: string | null;
  settle: (result: CommandResult) => void;
  cancelDeadline: () => void;
}

const NOBODY_ANSWERED = 'Nenhuma janela dona do terminal respondeu a tempo.';

const timer: After = (delayMs, task) => {
  const handle = setTimeout(task, delayMs);
  handle.unref();
  return () => {
    clearTimeout(handle);
  };
};

export function createEventCommandChannel(
  options: EventCommandChannelOptions,
): EventCommandChannel {
  const after = options.after ?? timer;
  const deadlineMs = options.deadlineMs ?? COMMAND_DEADLINE_MS;
  const pending = new Map<string, Pending>();

  function finished(commandId: string, result: CommandResult): void {
    const waiting = pending.get(commandId);
    if (!waiting) return;
    pending.delete(commandId);
    waiting.cancelDeadline();
    options.record({ type: 'assistant.command_finished', payload: { commandId, ...result } });
    waiting.settle(result);
  }

  return {
    run(command) {
      const commandId = options.newId();
      const deadline = new Date(options.now().getTime() + deadlineMs).toISOString();
      return new Promise<CommandResult>((settle) => {
        const cancelDeadline = after(deadlineMs, () => {
          finished(commandId, { outcome: 'expired', message: NOBODY_ANSWERED });
        });
        pending.set(commandId, { claimedBy: null, settle, cancelDeadline });
        options.record({
          type: 'assistant.command_requested',
          payload: { commandId, assistantId: ROOT_ASSISTANT_ID, command, deadline },
        });
      });
    },
    claim(commandId, windowId) {
      const waiting = pending.get(commandId);
      if (waiting?.claimedBy !== null) return false;
      waiting.claimedBy = windowId;
      options.record({ type: 'assistant.command_claimed', payload: { commandId, windowId } });
      return true;
    },
    finish(commandId, result) {
      if (pending.get(commandId)?.claimedBy !== result.windowId) return false;
      finished(commandId, { outcome: result.ok ? 'done' : 'failed', message: result.message });
      return true;
    },
  };
}
