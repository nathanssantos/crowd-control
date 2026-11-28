import { emptyWorkspace } from '@crowd-control/core';
import { describe, expect, it } from 'vitest';
import { terminalCommands } from '../terminal-commands.ts';

function commandsWith(
  assistantConversation?: () => Promise<{ command: string; directory: string }>,
) {
  return terminalCommands({
    workspace: emptyWorkspace,
    projectPath: () => '/repos/shop',
    accountFolders: { loginCommand: () => 'claude' },
    setup: { commandFor: () => Promise.resolve(null) },
    loginDirectory: '/tmp/login',
    ...(assistantConversation ? { assistantConversation } : {}),
  });
}

describe('a terminal for the assistant conversation', () => {
  it('takes its command from the hand-over, born in the service', async () => {
    const commandFor = commandsWith(() =>
      Promise.resolve({ command: "claude --resume 'claude-7'", directory: '/home/dev/assistant' }),
    );
    expect(await commandFor({ kind: 'assistant_conversation' })).toEqual({
      command: "claude --resume 'claude-7'",
      directory: '/home/dev/assistant',
    });
  });

  it('is refused where the assistant is simulated', async () => {
    await expect(commandsWith()({ kind: 'assistant_conversation' })).rejects.toThrow(
      /cannot open in a terminal/u,
    );
  });
});
