import type {
  AssistantCommand,
  EventEnvelope,
  TerminalSession,
  TerminalState,
} from '@crowd-control/protocol';
import type { CommandResult, EventCommandChannel } from './command-channel.ts';

export interface TypingHoldOptions {
  channel: EventCommandChannel;
  sessions: () => Readonly<Record<string, TerminalSession>>;
  turnEndedInTranscript: (session: TerminalSession) => boolean;
}

export interface TypingHold {
  commands: EventCommandChannel;
  watch: (event: EventEnvelope) => void;
}

interface HeldTyping {
  sessionId: string;
  command: AssistantCommand;
  settle: (result: CommandResult) => void;
}

const READY_FOR_TEXT: ReadonlySet<TerminalState> = new Set(['idle', 'failed', 'working']);
const UNKNOWN_STATE: TerminalState = 'unknown';

const SESSIONS_MOVED: ReadonlySet<string> = new Set([
  'terminal.session_seen',
  'terminal.session_closed',
]);

function typedSession(
  command: AssistantCommand,
  sessionOfTerminal: ReadonlyMap<string, string>,
): string | null {
  if (command.kind === 'type_into_session') return command.sessionId;
  if (command.kind === 'type_into_terminal')
    return sessionOfTerminal.get(command.terminalId) ?? null;
  return null;
}

function learnedTerminal(event: EventEnvelope): { terminalId: string; sessionId: string } | null {
  if (event.type === 'assistant.handed_over') return event.payload;
  if (event.type !== 'assistant.project_conversation_attached') return null;
  const { terminalId, sessionId } = event.payload;
  return terminalId === null || sessionId === null ? null : { terminalId, sessionId };
}

export function createTypingHold({
  channel,
  sessions,
  turnEndedInTranscript,
}: TypingHoldOptions): TypingHold {
  const sessionOfTerminal = new Map<string, string>();
  let held: HeldTyping[] = [];
  const notReadyForText = (sessionId: string) => {
    const session = sessions()[sessionId];
    if (session === undefined) return false;
    if (session.waiting !== null) return true;
    if (session.state === UNKNOWN_STATE) return !turnEndedInTranscript(session);
    return !READY_FOR_TEXT.has(session.state);
  };
  const release = () => {
    const kept: HeldTyping[] = [];
    for (const each of held) {
      if (notReadyForText(each.sessionId)) kept.push(each);
      else void channel.run(each.command).then(each.settle);
    }
    held = kept;
  };
  return {
    commands: {
      ...channel,
      run: (command) => {
        const sessionId = typedSession(command, sessionOfTerminal);
        if (sessionId === null) return channel.run(command);
        const queuedBehind = held.some((each) => each.sessionId === sessionId);
        if (!queuedBehind && !notReadyForText(sessionId)) return channel.run(command);
        return new Promise<CommandResult>((settle) => {
          held.push({ sessionId, command, settle });
        });
      },
    },
    watch: (event) => {
      const learned = learnedTerminal(event);
      if (learned !== null) sessionOfTerminal.set(learned.terminalId, learned.sessionId);
      if (held.length > 0 && SESSIONS_MOVED.has(event.type)) queueMicrotask(release);
    },
  };
}
