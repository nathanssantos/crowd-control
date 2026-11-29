import { CommandIcon, IconButton } from '@crowd-control/ui';
import { CommandToCopy } from '../../components/CommandToCopy.tsx';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { messages } from '../../messages.ts';
import type { Opening } from './useOpenInClaudeCode.ts';
import { askToShowTerminal, embedderOf } from '../terminal/terminalMessage.ts';

const words = messages.assistant;

export function OpenInClaudeCodeButton({
  onOpen,
  waiting = false,
  handedOverTo,
  offWhileHandedOver = false,
}: {
  onOpen: () => void;
  waiting?: boolean;
  offWhileHandedOver?: boolean;
  handedOverTo: { terminalId: string; showCommand: (terminalId: string) => void } | null;
}) {
  if (handedOverTo !== null && offWhileHandedOver) {
    return (
      <IconButton label={words.openInClaudeCode} tooltip={words.handedOver} size="sm" disabled>
        <CommandIcon />
      </IconButton>
    );
  }
  if (handedOverTo !== null) {
    return (
      <IconButton
        label={words.showTerminal}
        tooltip={words.handedOver}
        size="sm"
        onClick={() => {
          const embedder = embedderOf(window);
          if (embedder === null) handedOverTo.showCommand(handedOverTo.terminalId);
          else askToShowTerminal(embedder, handedOverTo.terminalId);
        }}
      >
        <CommandIcon />
      </IconButton>
    );
  }
  return (
    <IconButton
      label={words.openInClaudeCode}
      tooltip={waiting ? words.openingInClaudeCode : true}
      size="sm"
      disabled={waiting}
      aria-busy={waiting}
      onClick={() => {
        onOpen();
      }}
    >
      <CommandIcon />
    </IconButton>
  );
}

export function OpeningNotice({ opening }: { opening: Opening }) {
  if (opening.kind === 'failed') {
    return <FailureNotice summary={words.openInClaudeCodeFailed} error={opening.error} />;
  }
  if (opening.kind !== 'to_run') return null;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-dense">{words.noVsCodeWindow}</p>
      <CommandToCopy command={opening.command} />
    </div>
  );
}
