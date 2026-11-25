import type { Connection, SetupDetails, SetupReport } from '@crowd-control/protocol';

export const SETUP_STEPS = ['tools', 'keys', 'identity', 'notes', 'proof'] as const;
export type SetupStepId = (typeof SETUP_STEPS)[number];
export type SetupStepState = 'unknown' | 'ready' | 'missing' | 'optional';

export interface SetupStep {
  id: SetupStepId;
  state: SetupStepState;
}

export interface SetupFindings {
  report: SetupReport | null;
  details: SetupDetails | null;
  connections: Connection[] | null;
}

const SETUP_PROGRAMS: ReadonlySet<string> = new Set([
  'aws',
  'az',
  'brew',
  'claude',
  'corepack',
  'gcloud',
  'gh',
  'glab',
  'npm',
  'nvm',
  'pnpm',
  'sdk',
  'winget',
  'xcode-select',
]);
const SETUP_VERBS: ReadonlySet<string> = new Set([
  'add',
  'enable',
  'install',
  '--install',
  'login',
  'use',
]);
const VERB_REACH = 3;
const PLAIN_WORDS = /^[\w@./:=+,~-]+(?: [\w@./:=+,~-]+)*$/;
const QUOTED_SPAN = /`([^`]+)`/g;

export function setupCommandIn(fix: string): string | null {
  const whole = fix.trim();
  if (isSetupCommand(whole)) return whole;
  const quoted = new Set(
    [...whole.matchAll(QUOTED_SPAN)].map((span) => (span[1] ?? '').trim()).filter(isSetupCommand),
  );
  const [only] = quoted;
  return quoted.size === 1 && only !== undefined ? only : null;
}

function isSetupCommand(text: string): boolean {
  if (!PLAIN_WORDS.test(text)) return false;
  const [program = '', ...rest] = text.split(' ');
  return (
    SETUP_PROGRAMS.has(program) && rest.slice(0, VERB_REACH).some((word) => SETUP_VERBS.has(word))
  );
}

export function setupSteps(findings: SetupFindings): SetupStep[] {
  return SETUP_STEPS.map((id) => ({ id, state: STATE_OF_STEP[id](findings) }));
}

export function firstStepToDo(steps: SetupStep[]): SetupStepId | null {
  return (
    steps.find((step) => step.state === 'missing')?.id ??
    steps.find((step) => step.state === 'unknown')?.id ??
    null
  );
}

const STATE_OF_STEP: Record<SetupStepId, (findings: SetupFindings) => SetupStepState> = {
  tools: ({ report }) => {
    if (report === null) return 'unknown';
    if (report.missingRequired.length > 0) return 'missing';
    return report.missingOptional.length > 0 ? 'optional' : 'ready';
  },
  keys: ({ details }) => {
    if (details === null) return 'unknown';
    return details.keys.list.every((key) => key.present) ? 'ready' : 'missing';
  },
  identity: ({ details }) => {
    if (details === null) return 'unknown';
    const { provider, login, emails } = details.identity;
    const named = provider === null || login !== null;
    return named && emails.length > 0 ? 'ready' : 'missing';
  },
  notes: ({ details }) => {
    if (details === null) return 'unknown';
    return details.notes.length === 0 ? 'ready' : 'optional';
  },
  proof: ({ connections }) => {
    if (connections === null) return 'unknown';
    if (connections.some((connection) => connection.state === 'error')) return 'missing';
    return connections.some((connection) => connection.state === 'ok') ? 'ready' : 'optional';
  },
};
