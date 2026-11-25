import type { SetupDetails, SetupReport } from '@crowd-control/protocol';
import { FIXTURE_TIME } from './fixtures.ts';

export const SETUP_READY: SetupReport = {
  checkedAt: FIXTURE_TIME,
  missingRequired: [],
  missingOptional: [],
  missingKeys: [],
  presentKeys: [],
  fixes: {},
  commands: {},
  codeHostLogin: null,
  keysFile: null,
};

export function setupReport(overrides: Partial<SetupReport> = {}): SetupReport {
  return {
    ...SETUP_READY,
    missingRequired: ['gh', 'java 21'],
    missingOptional: ['docker'],
    fixes: {
      gh: 'gh auth login',
      'java 21': 'install JDK 21 and point JAVA_HOME at it',
      docker: 'open Docker Desktop',
    },
    commands: { gh: 'gh auth login' },
    codeHostLogin: 'person',
    ...overrides,
  };
}

export function setupDetails(overrides: Partial<SetupDetails> = {}): SetupDetails {
  return {
    keys: {
      file: { path: '/repos/shop/.env.local', refusal: null },
      list: [
        { name: 'GITHUB_TOKEN', description: 'reads reviews', present: true, hasDefault: false },
        {
          name: 'BOARD_API_TOKEN',
          description: 'reads the board',
          present: false,
          hasDefault: false,
        },
        { name: 'DEV_PASSWORD', description: '', present: false, hasDefault: true },
      ],
    },
    identity: {
      provider: 'github',
      login: 'person',
      emails: ['person@company.test'],
      suggestedEmails: [],
      file: { path: '/repos/shop/.claude/projeto.local.json', refusal: null },
    },
    notes: [],
    ...overrides,
  };
}

export function readyDetails(): SetupDetails {
  const { keys, ...rest } = setupDetails();
  return { ...rest, keys: { ...keys, list: keys.list.map((key) => ({ ...key, present: true })) } };
}
