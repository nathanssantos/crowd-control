import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { OPENING_PROGRAM, openingArguments } from '../screens/terminal-opening.ts';
import {
  emptyInheritedSession,
  INHERITED_SESSION_VARIABLES,
  inheritedSessionOf,
  inheritedSessionWarning,
  type VariableMutators,
  withoutInheritedSession,
} from './inherited-session.ts';

const PARENT_SESSION = {
  CLAUDECODE: '1',
  CLAUDE_CODE_CHILD_SESSION: '1',
  CLAUDE_CODE_CHILD_NOTES_DIR: '/parent/notes',
  CLAUDE_CODE_SESSION_ID: 'parent-session',
  CLAUDE_CODE_SESSION_ATTENDED: '1',
  CLAUDE_CODE_MESSAGING_SOCKET: '/parent/inbox.sock',
  CLAUDE_CODE_MESSAGING_TOKEN: 'parent-token',
  CLAUDE_CODE_BRIDGE_SESSION_ID: 'parent-bridge',
  CLAUDE_CODE_ENTRYPOINT: 'cli',
  CLAUDE_CODE_EXECPATH: '/parent/claude',
  CLAUDE_JOB_DIR: '/parent/job',
  CLAUDE_PID: '4242',
  CLAUDE_EFFORT: 'high',
};

const PERSON_SETTINGS = {
  CLAUDE_CONFIG_DIR: '/accounts/work',
  CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: '1',
  CLAUDE_CODE_EFFORT_LEVEL: 'medium',
  CLAUDE_CODE_USE_BEDROCK: '1',
  ANTHROPIC_BASE_URL: 'https://gateway.example',
  ANTHROPIC_MODEL: 'some-model',
  HTTPS_PROXY: 'http://proxy.example:3128',
};

const POLLUTED = {
  PATH: process.env.PATH ?? '/usr/bin:/bin',
  ...PARENT_SESSION,
  ...PERSON_SETTINGS,
};

function variablesSeenBy(program: string, programArguments: string[]): Record<string, string> {
  const printed = execFileSync(program, programArguments, { env: POLLUTED, encoding: 'utf8' });
  return Object.fromEntries(
    printed
      .split('\n')
      .filter((line) => line.includes('='))
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
  );
}

function sessionVariablesIn(seen: Record<string, string>): string[] {
  return Object.keys(seen).filter((name) => name in PARENT_SESSION);
}

describe('the variables of a parent Claude Code session', () => {
  it('are the ones Claude Code sets for its own child processes, never a setting of the person', () => {
    expect(INHERITED_SESSION_VARIABLES.toSorted()).toEqual(Object.keys(PARENT_SESSION).sort());
    for (const setting of Object.keys(PERSON_SETTINGS)) {
      expect(INHERITED_SESSION_VARIABLES).not.toContain(setting);
    }
  });

  it('are found only when the environment carries them', () => {
    expect(inheritedSessionOf({ CLAUDE_PID: '1', CLAUDE_CONFIG_DIR: '/a', HOME: '/h' })).toEqual([
      'CLAUDE_PID',
    ]);
    expect(inheritedSessionOf(PERSON_SETTINGS)).toEqual([]);
  });
});

describe('a terminal Crowd Control opens for a service purpose', () => {
  it('runs the command with no variable of the parent session and with every setting of the person', () => {
    const seen = variablesSeenBy(OPENING_PROGRAM, openingArguments('printenv'));
    expect(sessionVariablesIn(seen)).toEqual([]);
    expect(seen).toMatchObject(PERSON_SETTINGS);
  });

  it('still hands the account folder the command sets to the program it runs', () => {
    const seen = variablesSeenBy(
      OPENING_PROGRAM,
      openingArguments("CLAUDE_CONFIG_DIR='/accounts/the team' printenv"),
    );
    expect(seen.CLAUDE_CONFIG_DIR).toBe('/accounts/the team');
    expect(sessionVariablesIn(seen)).toEqual([]);
  });

  it('runs the command through the shell, as the service gave it', () => {
    expect(openingArguments("CLAUDE_CONFIG_DIR='/a b' claude").slice(-3)).toEqual([
      '/bin/sh',
      '-c',
      "CLAUDE_CONFIG_DIR='/a b' claude",
    ]);
  });
});

describe('a command Crowd Control types into a terminal of the window', () => {
  it('runs with no variable of the parent session and with every setting of the person', () => {
    const seen = variablesSeenBy('/bin/sh', ['-c', withoutInheritedSession('printenv')]);
    expect(sessionVariablesIn(seen)).toEqual([]);
    expect(seen).toMatchObject(PERSON_SETTINGS);
  });

  it('keeps the account the command chooses', () => {
    const chosen = variablesSeenBy('/bin/sh', [
      '-c',
      withoutInheritedSession("CLAUDE_CONFIG_DIR='/accounts/other' printenv"),
    ]);
    expect(chosen.CLAUDE_CONFIG_DIR).toBe('/accounts/other');
    const machine = variablesSeenBy('/bin/sh', [
      '-c',
      withoutInheritedSession('env -u CLAUDE_CONFIG_DIR printenv'),
    ]);
    expect(machine.CLAUDE_CONFIG_DIR).toBeUndefined();
    expect(sessionVariablesIn(machine)).toEqual([]);
  });
});

describe('the other terminals of the window', () => {
  function recordingCollection(): VariableMutators & {
    replaced: Map<string, string>;
    deleted: string[];
  } {
    const replaced = new Map<string, string>();
    const deleted: string[] = [];
    return {
      replaced,
      deleted,
      replace: (variable, value) => {
        replaced.set(variable, value);
      },
      delete: (variable) => {
        deleted.push(variable);
      },
    };
  }

  it('get every inherited session variable emptied, and nothing else changed', () => {
    const collection = recordingCollection();
    const inherited = emptyInheritedSession(collection, {
      ...PERSON_SETTINGS,
      CLAUDECODE: '1',
      CLAUDE_CODE_SESSION_ID: 'parent-session',
      CLAUDE_CODE_MESSAGING_SOCKET: '/parent/inbox.sock',
    });
    expect(inherited).toEqual([
      'CLAUDECODE',
      'CLAUDE_CODE_SESSION_ID',
      'CLAUDE_CODE_MESSAGING_SOCKET',
    ]);
    expect(Object.fromEntries(collection.replaced)).toEqual({
      CLAUDECODE: '',
      CLAUDE_CODE_SESSION_ID: '',
      CLAUDE_CODE_MESSAGING_SOCKET: '',
    });
    expect(collection.deleted.toSorted()).toEqual(
      INHERITED_SESSION_VARIABLES.filter((variable) => !inherited.includes(variable)).sort(),
    );
  });

  it('are left as they are when the window inherited no session, dropping what an earlier window left', () => {
    const collection = recordingCollection();
    expect(emptyInheritedSession(collection, PERSON_SETTINGS)).toEqual([]);
    expect(collection.replaced.size).toBe(0);
    expect(collection.deleted).toEqual([...INHERITED_SESSION_VARIABLES]);
  });
});

describe('the warning in the output of the extension', () => {
  it('names what the window inherited, and stays quiet when it inherited nothing', () => {
    expect(inheritedSessionWarning(['CLAUDECODE', 'CLAUDE_PID'])).toContain(
      'CLAUDECODE, CLAUDE_PID',
    );
    expect(inheritedSessionWarning([])).toBeNull();
  });
});
