import { CommandIcon, IconButton, type IconButtonSize } from '@crowd-control/ui';
import { CommandToCopy } from '../../components/CommandToCopy.tsx';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { messages } from '../../messages.ts';
import type { Opening } from './useOpenInClaudeCode.ts';
import { type CircleRowPlace, tooltipPropsOf } from './circleRow.ts';
import { askToShowTerminal, embedderOf } from '../terminal/terminalMessage.ts';

const words = messages.assistant;

interface OpenInClaudeCodeButtonProps {
  onOpen: () => void;
  waiting?: boolean;
  offWhileHandedOver?: boolean;
  size?: IconButtonSize;
  circleRow?: CircleRowPlace;
  handedOverTo: { terminalId: string; showCommand: (terminalId: string) => void } | null;
}

function handedOverTooltipOf(circleRow: CircleRowPlace | undefined) {
  return tooltipPropsOf(circleRow, {
    long: words.handedOver,
    short: words.circleHints.handedOver,
  });
}

function openTooltipOf(circleRow: CircleRowPlace | undefined, waiting: boolean) {
  return tooltipPropsOf(circleRow, {
    long: waiting ? words.openingInClaudeCode : true,
    short: waiting ? words.circleHints.openingInClaudeCode : words.circleHints.openInClaudeCode,
  });
}

export function OpenInClaudeCodeButton({
  onOpen,
  waiting = false,
  handedOverTo,
  offWhileHandedOver = false,
  size = 'sm',
  circleRow,
}: OpenInClaudeCodeButtonProps) {
  const handedOverTooltip = handedOverTooltipOf(circleRow);
  if (handedOverTo !== null && offWhileHandedOver) {
    return (
      <IconButton label={words.openInClaudeCode} {...handedOverTooltip} size={size} disabled>
        <CommandIcon />
      </IconButton>
    );
  }
  if (handedOverTo !== null) {
    return (
      <IconButton
        label={words.showTerminal}
        {...handedOverTooltip}
        size={size}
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
      {...openTooltipOf(circleRow, waiting)}
      size={size}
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
