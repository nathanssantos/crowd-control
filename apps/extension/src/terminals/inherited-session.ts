export const INHERITED_SESSION_VARIABLES = [
  'CLAUDECODE',
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_CHILD_NOTES_DIR',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_SESSION_ATTENDED',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_CODE_BRIDGE_SESSION_ID',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_EXECPATH',
  'CLAUDE_JOB_DIR',
  'CLAUDE_PID',
  'CLAUDE_EFFORT',
] as const;

export const ENV_PROGRAM = '/usr/bin/env';
const UNSET_FLAG = '-u';
const EMPTIED = '';

type Environment = Readonly<Record<string, string | undefined>>;

export interface VariableMutators {
  replace: (variable: string, value: string) => void;
  delete: (variable: string) => void;
}

export function unsetInheritedSessionArguments(): string[] {
  return INHERITED_SESSION_VARIABLES.flatMap((variable) => [UNSET_FLAG, variable]);
}

export function withoutInheritedSession(command: string): string {
  return ['env', ...unsetInheritedSessionArguments(), command].join(' ');
}

export function inheritedSessionOf(environment: Environment): string[] {
  return INHERITED_SESSION_VARIABLES.filter((variable) => environment[variable] !== undefined);
}

export function environmentWithoutInheritedSession(environment: Environment): Environment {
  const inherited: ReadonlySet<string> = new Set(INHERITED_SESSION_VARIABLES);
  return Object.fromEntries(Object.entries(environment).filter(([name]) => !inherited.has(name)));
}

export function emptyInheritedSession(
  collection: VariableMutators,
  environment: Environment,
): string[] {
  const inherited = inheritedSessionOf(environment);
  for (const variable of INHERITED_SESSION_VARIABLES) {
    if (inherited.includes(variable)) collection.replace(variable, EMPTIED);
    else collection.delete(variable);
  }
  return inherited;
}

export function inheritedSessionWarning(inherited: readonly string[]): string | null {
  if (inherited.length === 0) return null;
  return `Esta janela herdou variáveis de outra sessão do Claude Code (${inherited.join(', ')}). Os terminais que o Crowd Control abre saem sem elas; nos outros terminais da janela elas ficam vazias.`;
}
