import {
  MANAGED_SESSION_VARIABLE,
  OBSERVATION_CONFIG_DIRECTORY_HEADER,
  OBSERVATION_PID_HEADER,
  OBSERVATION_TERM_PROGRAM_HEADER,
  type ObservationHook,
} from '@crowd-control/protocol';

export const OLDEST_CLAUDE_VERSION = '2.1.332';

const FOLLOWED_EVENTS = [
  'SessionStart',
  'UserPromptSubmit',
  'PermissionRequest',
  'PostToolBatch',
  'Notification',
  'Stop',
  'StopFailure',
  'SubagentStart',
  'SubagentStop',
  'SessionEnd',
] as const;

const LAST_EVENT = 'SessionEnd';
const ANSWERED_EVENTS: ReadonlySet<string> = new Set(['SessionStart', 'UserPromptSubmit']);
const TIMEOUT_SECONDS = 5;
const LAST_EVENT_TIMEOUT_SECONDS = 2;
const ANSWER_TIMEOUT_SECONDS = 3;

export interface HookEntry {
  type: 'command';
  command: string;
  timeout: number;
  async?: true;
}

export interface HookGroup {
  hooks: HookEntry[];
}

function shellQuoted(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function headerAtRunTime(name: string, variable: string): string {
  return `--header "${name}: $` + `{${variable}:-}"`;
}

function sendCommand(curlConfigFile: string, flags: string): string {
  const headers = [
    `--header "${OBSERVATION_PID_HEADER}: $PPID"`,
    headerAtRunTime(OBSERVATION_CONFIG_DIRECTORY_HEADER, 'CLAUDE_CONFIG_DIR'),
    headerAtRunTime(OBSERVATION_TERM_PROGRAM_HEADER, 'TERM_PROGRAM'),
  ].join(' ');
  return `curl -q ${flags}--config ${shellQuoted(curlConfigFile)} ${headers} --data-binary @-`;
}

function unlessManaged(command: string): string {
  return `if [ -n "$${MANAGED_SESSION_VARIABLE}" ]; then cat >/dev/null; else ${command}; fi; true`;
}

export function observationCommand(curlConfigFile: string): string {
  return unlessManaged(`${sendCommand(curlConfigFile, '')} >/dev/null 2>&1`);
}

export function answeredObservationCommand(curlConfigFile: string): string {
  return unlessManaged(`${sendCommand(curlConfigFile, '--fail ')} 2>/dev/null`);
}

function groupOf(curlConfigFile: string, event: string): HookEntry {
  if (ANSWERED_EVENTS.has(event)) {
    const command = answeredObservationCommand(curlConfigFile);
    return { type: 'command', command, timeout: ANSWER_TIMEOUT_SECONDS };
  }
  const command = observationCommand(curlConfigFile);
  return event === LAST_EVENT
    ? { type: 'command', command, timeout: LAST_EVENT_TIMEOUT_SECONDS }
    : { type: 'command', command, timeout: TIMEOUT_SECONDS, async: true };
}

export function isObservationCommand(command: unknown, curlConfigFile: string): boolean {
  return typeof command === 'string' && command.includes(shellQuoted(curlConfigFile));
}

export function observationGroups(curlConfigFile: string): [string, HookGroup][] {
  return FOLLOWED_EVENTS.map((event) => [event, { hooks: [groupOf(curlConfigFile, event)] }]);
}

export function observationHooks(curlConfigFile: string): ObservationHook[] {
  return observationGroups(curlConfigFile).map(([event, group]) => ({
    event,
    matcher: null,
    command: group.hooks[0]?.command ?? '',
  }));
}

export interface CurlDelivery {
  address: string;
  secretHeader: string;
  secret: string;
}

export function curlConfig({ address, secretHeader, secret }: CurlDelivery): string {
  return [
    `url = "${address}"`,
    'request = "POST"',
    'header = "content-type: application/json"',
    `header = "${secretHeader}: ${secret}"`,
    'noproxy = "*"',
    'connect-timeout = 1',
    'max-time = 2',
    'silent',
    '',
  ].join('\n');
}
