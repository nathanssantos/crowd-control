import type { ProjectConversation } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { createScriptedProjectConversations } from './scripted-project-conversations.ts';

const FOLDER = '/repos/shop';
const ASKED = 'asked';

function scripted() {
  const shown: (ProjectConversation | null)[] = [];
  const choice = createScriptedProjectConversations((conversation) => shown.push(conversation));
  return { choice, shown };
}

describe('the scripted project conversations', () => {
  it('lists three sessions, one per place, with none attached at first', () => {
    const listed = scripted().choice.list(FOLDER);
    expect(listed.attached).toBeNull();
    expect(listed.sessions.map((session) => session.place)).toEqual([
      'vscode',
      'elsewhere',
      'history',
    ]);
  });

  it('a session running in VS Code is attached in its terminal, with nothing to open', async () => {
    const { choice, shown } = scripted();
    await expect(choice.attach(FOLDER, { sessionId: 'scripted-vscode' })).resolves.toEqual({
      opened: null,
    });
    expect(shown).toEqual([
      {
        folder: FOLDER,
        sessionId: 'scripted-vscode',
        terminalId: 'scripted-terminal',
        origin: 'running',
        title: 'Ajustar o checkout',
        canType: true,
        model: 'sonnet',
        effort: 'high',
        permissionMode: 'auto',
        optionsControl: 'typed',
      },
    ]);
    expect(choice.list(FOLDER).attached?.sessionId).toBe('scripted-vscode');
  });

  it('a session running elsewhere is followed without a terminal and cannot be typed into', async () => {
    const { choice, shown } = scripted();
    await choice.attach(FOLDER, { sessionId: 'scripted-elsewhere' });
    expect(shown[0]).toMatchObject({
      terminalId: null,
      origin: 'running',
      canType: false,
      optionsControl: 'read_only',
    });
  });

  it('a session from the history is resumed in a new terminal', async () => {
    const { choice, shown } = scripted();
    await expect(choice.attach(FOLDER, { sessionId: 'scripted-history' })).resolves.toEqual({
      opened: {
        terminalId: 'scripted-terminal',
        inVsCode: false,
        command: 'claude --resume scripted-history',
      },
    });
    expect(shown[0]).toMatchObject({ origin: 'opened', title: 'Migração do banco', canType: true });
  });

  it('a new conversation opens in VS Code with no title', async () => {
    const { choice, shown } = scripted();
    await expect(choice.attach(FOLDER, { sessionId: null })).resolves.toEqual({
      opened: { terminalId: 'scripted-terminal', inVsCode: true, command: 'claude --resume new' },
    });
    expect(shown[0]).toMatchObject({ sessionId: null, title: null, origin: 'opened' });
  });

  it('detaching clears the attached conversation once, then says there was nothing', async () => {
    const { choice, shown } = scripted();
    expect(choice.detach(FOLDER, ASKED)).toBe(false);
    await choice.attach(FOLDER, { sessionId: 'scripted-vscode' });
    expect(choice.detach(FOLDER, ASKED)).toBe(true);
    expect(shown.at(-1)).toBeNull();
    expect(choice.list(FOLDER).attached).toBeNull();
    expect(choice.detach(FOLDER, ASKED)).toBe(false);
  });

  it('a mode switched in the attached conversation shows on it, and with none attached nothing is shown', async () => {
    const { choice, shown } = scripted();
    expect(choice.modeSeen('plan')).toBe(false);
    expect(shown).toEqual([]);
    await choice.attach(FOLDER, { sessionId: 'scripted-vscode' });
    expect(choice.modeSeen('plan')).toBe(true);
    expect(shown.at(-1)).toMatchObject({ sessionId: 'scripted-vscode', permissionMode: 'plan' });
    expect(choice.list(FOLDER).attached?.permissionMode).toBe('plan');
  });
});
