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
const TIMEOUT_SECONDS = 5;
const LAST_EVENT_TIMEOUT_SECONDS = 2;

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

export function observationCommand(curlConfigFile: string): string {
  const headers = [
    `--header "${OBSERVATION_PID_HEADER}: $PPID"`,
    headerAtRunTime(OBSERVATION_CONFIG_DIRECTORY_HEADER, 'CLAUDE_CONFIG_DIR'),
    headerAtRunTime(OBSERVATION_TERM_PROGRAM_HEADER, 'TERM_PROGRAM'),
  ].join(' ');
  const send = `curl -q --config ${shellQuoted(curlConfigFile)} ${headers} --data-binary @-`;
  return `if [ -n "$${MANAGED_SESSION_VARIABLE}" ]; then cat >/dev/null; else ${send} >/dev/null 2>&1; fi; true`;
}

export function isObservationCommand(command: unknown, curlConfigFile: string): boolean {
  return typeof command === 'string' && command.includes(shellQuoted(curlConfigFile));
}

export function observationGroups(curlConfigFile: string): [string, HookGroup][] {
  const command = observationCommand(curlConfigFile);
  return FOLLOWED_EVENTS.map((event) => [
    event,
    {
      hooks: [
        event === LAST_EVENT
          ? { type: 'command', command, timeout: LAST_EVENT_TIMEOUT_SECONDS }
          : { type: 'command', command, timeout: TIMEOUT_SECONDS, async: true },
      ],
    },
  ]);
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
    'output = "/dev/null"',
    '',
  ].join('\n');
}
