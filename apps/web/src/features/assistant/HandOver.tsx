import { Banner, Button, CommandIcon, IconButton } from '@crowd-control/ui';
import { CommandToCopy } from '../../components/CommandToCopy.tsx';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { messages } from '../../messages.ts';
import type { Opening } from './useOpenInClaudeCode.ts';
import { askToShowTerminal, embeddingWindow } from '../terminal/terminalMessage.ts';

const words = messages.assistant;

export function OpenInClaudeCodeButton({
  onOpen,
  disabled,
}: {
  onOpen: () => void;
  disabled: boolean;
}) {
  return (
    <IconButton label={words.openInClaudeCode} size="sm" disabled={disabled} onClick={onOpen}>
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
      <p className="text-sm">{words.runInTerminal}</p>
      <CommandToCopy command={opening.terminal.command} />
    </div>
  );
}

export function HandedOverNotice({ terminalId }: { terminalId: string }) {
  const embedder = embeddingWindow(window);
  return (
    <Banner
      tone="accent"
      role="status"
      icon={<CommandIcon />}
      {...(embedder === null
        ? {}
        : {
            action: (
              <Button
                size="sm"
                onClick={() => {
                  askToShowTerminal(embedder, terminalId);
                }}
              >
                {words.showTerminal}
              </Button>
            ),
          })}
    >
      <p className="font-medium">{words.handedOver}</p>
      <p className="text-xs">{words.handedOverBack}</p>
    </Banner>
  );
}
