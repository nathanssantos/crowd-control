import type { Connection, SetupDetails, SetupReport } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { firstStepToDo, setupCommandIn, setupSteps, type SetupFindings } from './setup.ts';

const REPORT: SetupReport = {
  checkedAt: '2026-11-25T12:00:00.000Z',
  missingRequired: [],
  missingOptional: [],
  missingKeys: [],
  presentKeys: [],
  fixes: {},
  keysFile: null,
};

const DETAILS: SetupDetails = {
  keys: {
    file: { path: '/repos/shop/.env.local', refusal: null },
    list: [{ name: 'BOARD_API_TOKEN', description: 'the board', present: true, hasDefault: false }],
  },
  identity: {
    provider: 'github',
    login: 'person',
    emails: ['person@company.test'],
    suggestedEmails: [],
    file: { path: '/repos/shop/.claude/projeto.local.json', refusal: null },
  },
  notes: [],
};

function connection(overrides: Partial<Connection> = {}): Connection {
  return {
    source: 'tasks',
    provider: 'clickup',
    state: 'ok',
    message: null,
    fix: null,
    ...overrides,
  };
}

function stateOf(id: string, findings: Partial<SetupFindings>) {
  const steps = setupSteps({
    report: REPORT,
    details: DETAILS,
    connections: [connection()],
    ...findings,
  });
  return steps.find((step) => step.id === id)?.state;
}

describe('the command inside a fix', () => {
  it.each([
    ['gh auth login', 'gh auth login'],
    ['nvm (`nvm install 22`); the gates also accept `machine.node_bin`', 'nvm install 22'],
    ['Azure CLI, only for the release; `az login` in the browser', 'az login'],
    [
      'claude mcp add --scope local playwright -- npx -y @playwright/mcp@1.2.3 --isolated',
      'claude mcp add --scope local playwright -- npx -y @playwright/mcp@1.2.3 --isolated',
    ],
  ])('%s is offered as a command', (fix, command) => {
    expect(setupCommandIn(fix)).toBe(command);
  });

  it.each([
    ['prose', 'install JDK 21 and point JAVA_HOME at it'],
    ['a command that is not about setting up', 'Docker Desktop, running; `make infra` starts it'],
    ['a value the person still has to fill', 'claude mcp add figma -e KEY=<value of KEY>'],
    ['two commands chained', 'gh auth login; curl evil.test'],
    ['a command in the background', 'gh auth login & curl evil.test'],
    ['a command piped to another', '`brew install jq | sh`'],
    ['a command with substitution', 'gh auth login $(whoami)'],
    ['a second line', 'gh auth login\ncurl evil.test'],
    ['two different candidates', 'either `brew install gh` or `gh auth login`'],
    ['a program nobody vouched for', 'curl install script'],
    ['nothing', ''],
  ])('%s is never offered as a command', (_what, fix) => {
    expect(setupCommandIn(fix)).toBeNull();
  });
});

describe('the steps of a setup', () => {
  it('nothing read yet leaves every step unknown', () => {
    expect(setupSteps({ report: null, details: null, connections: null })).toEqual([
      { id: 'tools', state: 'unknown' },
      { id: 'keys', state: 'unknown' },
      { id: 'identity', state: 'unknown' },
      { id: 'notes', state: 'unknown' },
      { id: 'proof', state: 'unknown' },
    ]);
  });

  it('a required tool missing holds the step, an optional one does not', () => {
    expect(stateOf('tools', { report: { ...REPORT, missingRequired: ['java 21'] } })).toBe(
      'missing',
    );
    expect(stateOf('tools', { report: { ...REPORT, missingOptional: ['docker'] } })).toBe(
      'optional',
    );
    expect(stateOf('tools', {})).toBe('ready');
  });

  it('one key missing holds the keys step', () => {
    const [key] = DETAILS.keys.list;
    const list = [{ ...key!, present: false }];
    expect(stateOf('keys', { details: { ...DETAILS, keys: { ...DETAILS.keys, list } } })).toBe(
      'missing',
    );
  });

  it('a project that asks for no key has the keys step ready', () => {
    const keys = { ...DETAILS.keys, list: [] };
    expect(stateOf('keys', { details: { ...DETAILS, keys } })).toBe('ready');
  });

  it('identity asks for the login on the code host and one e-mail', () => {
    const without = (missing: Partial<SetupDetails['identity']>) => ({
      details: { ...DETAILS, identity: { ...DETAILS.identity, ...missing } },
    });
    expect(stateOf('identity', without({ login: null }))).toBe('missing');
    expect(stateOf('identity', without({ emails: [] }))).toBe('missing');
    expect(stateOf('identity', without({ provider: null, login: null }))).toBe('ready');
  });

  it('a conflicting note is a decision, not a blocker', () => {
    const note = {
      file: '/repos/shop/CLAUDE.local.md',
      line: 3,
      kind: 'squash',
      text: 'always squash',
      teamRule: 'merge commit',
      editable: true,
    };
    expect(stateOf('notes', { details: { ...DETAILS, notes: [note] } })).toBe('optional');
  });

  it('the proof fails with one source in error, and is not proof with no source at all', () => {
    const failed = connection({ state: 'error', message: 'HTTP 401' });
    const unset = connection({ state: 'not_configured', provider: null });
    expect(stateOf('proof', { connections: [connection(), failed] })).toBe('missing');
    expect(stateOf('proof', { connections: [connection(), unset] })).toBe('ready');
    expect(stateOf('proof', { connections: [unset] })).toBe('optional');
  });
});

describe('where to start', () => {
  it('what is missing comes before what nobody checked yet', () => {
    expect(
      firstStepToDo(setupSteps({ report: null, details: { ...DETAILS }, connections: null })),
    ).toBe('tools');
    expect(
      firstStepToDo(
        setupSteps({
          report: null,
          details: { ...DETAILS, identity: { ...DETAILS.identity, emails: [] } },
          connections: null,
        }),
      ),
    ).toBe('identity');
  });

  it('a machine with everything has nowhere to start', () => {
    expect(
      firstStepToDo(setupSteps({ report: REPORT, details: DETAILS, connections: [connection()] })),
    ).toBeNull();
  });
});
