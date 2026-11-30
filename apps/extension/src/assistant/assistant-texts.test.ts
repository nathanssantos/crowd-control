import { emptyAssistantView } from '@crowd-control/core';
import { STARTING_ASSISTANT_STATUS } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { terminal, workspaceWith } from '../testing/workspaces.ts';
import { dictatingFor, dictationBar } from './dictation.ts';
import {
  INHERITED_SESSION_VARIABLES,
  withoutInheritedSession,
} from '../terminals/inherited-session.ts';
import { newSessionCommand } from './session-command.ts';
import { pastedText } from './terminal-text.ts';

const NOW = new Date('2026-11-28T12:00:00.000Z');

function dictating(sessionId: string | null) {
  const workspace = workspaceWith({ terminals: [terminal()] });
  return {
    ...workspace,
    assistant: {
      ...emptyAssistantView(),
      status: { ...STARTING_ASSISTANT_STATUS, dictatingFor: sessionId },
    },
  };
}

describe('text typed into a terminal', () => {
  it('goes as one paste, with Enter only when it is a request to send', () => {
    expect(pastedText('corrige o total', { submit: false })).toBe(
      '\u001b[200~corrige o total\u001b[201~',
    );
    expect(pastedText('roda os testes', { submit: true })).toBe(
      '\u001b[200~roda os testes\u001b[201~\r',
    );
  });

  it('an escape inside the text cannot end the paste early', () => {
    expect(pastedText('a\u001b[201~b', { submit: false })).toBe('\u001b[200~a[201~b\u001b[201~');
  });

  it('every C0 and C1 control character is dropped, except line breaks and tabs', () => {
    expect(pastedText('a\u0003b\u0004c\rd\u007fe\u0085f\u009bg\nh\ti', { submit: false })).toBe(
      '\u001b[200~abcdefg\nh\ti\u001b[201~',
    );
  });
});

describe('a session the assistant opens', () => {
  const workspace = {
    ...workspaceWith({}),
    accounts: {
      ...workspaceWith({}).accounts,
      work: {
        id: 'work',
        label: 'Trabalho',
        configDirectory: "/data/conta d'água",
        enabled: true,
        allowedProjectIds: null,
        identity: null,
      },
    },
  };
  const asked = { projectId: 'p-shop', directory: '/work/loja', request: "corrige o 'total'" };

  it('runs claude with the request as its first prompt, in the config folder of that account', () => {
    expect(newSessionCommand(workspace, { ...asked, accountId: 'work' })).toEqual({
      kind: 'ready',
      command: withoutInheritedSession(
        `CLAUDE_CONFIG_DIR='/data/conta d'\\''água' claude -- 'corrige o '\\''total'\\'''`,
      ),
      directory: '/work/loja',
      name: 'Loja',
    });
  });

  it('the account of the machine runs with no config folder inherited from the window', () => {
    expect(newSessionCommand(workspace, { ...asked, accountId: 'default' })).toMatchObject({
      command: withoutInheritedSession(
        `env -u CLAUDE_CONFIG_DIR claude -- 'corrige o '\\''total'\\'''`,
      ),
    });
  });

  it('starts as a session of its own, without the variables of a Claude Code session the window inherited', () => {
    const opened = newSessionCommand(workspace, { ...asked, accountId: 'work' });
    const command = opened.kind === 'ready' ? opened.command : '';
    const beforeClaude = command.slice(0, command.indexOf(' claude '));
    for (const variable of INHERITED_SESSION_VARIABLES) {
      expect(beforeClaude).toContain(`-u ${variable} `);
    }
    expect(beforeClaude).not.toContain('-u CLAUDE_CONFIG_DIR');
  });

  it('a project it does not know still opens in the folder asked, and an unknown account is refused', () => {
    expect(
      newSessionCommand(workspace, { ...asked, projectId: 'gone', accountId: 'default' }),
    ).toMatchObject({ name: 'Claude Code', directory: '/work/loja' });
    expect(newSessionCommand(workspace, { ...asked, accountId: 'nobody' })).toEqual({
      kind: 'unknown_account',
    });
    expect(
      newSessionCommand(workspace, { ...asked, projectId: null, accountId: null }),
    ).toMatchObject({
      name: 'Claude Code',
      command: withoutInheritedSession(
        `env -u CLAUDE_CONFIG_DIR claude -- 'corrige o '\\''total'\\'''`,
      ),
    });
  });
});

describe('the dictation in the status bar', () => {
  it('shows the session and its project while the service dictates for it', () => {
    expect(dictationBar(dictating('t1'), NOW)?.text).toBe('● Gravando · Loja');
    expect(dictatingFor(dictating('t1'))).toBe('t1');
  });

  it('a terminal with no session dictates as the terminal', () => {
    expect(dictationBar(dictating('terminal-77'), NOW)?.text).toBe('● Gravando · terminal');
  });

  it('nothing shows when nothing is dictated or the service is away', () => {
    expect(dictationBar(dictating(null), NOW)).toBeNull();
    expect(dictationBar(null, NOW)).toBeNull();
    expect(dictatingFor(null)).toBeNull();
  });
});
