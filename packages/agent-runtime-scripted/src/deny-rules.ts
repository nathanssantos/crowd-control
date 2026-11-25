const RULE = /^([a-z][\w-]*)(?:\((.+)\))?$/i;
const PREFIX_MARK = ':*';
const MAIN_ARGUMENT: Partial<Record<string, string>> = {
  Bash: 'command',
  Write: 'file_path',
  Edit: 'file_path',
  Read: 'file_path',
};

function argumentMatches(spec: string, value: string): boolean {
  return spec.endsWith(PREFIX_MARK)
    ? value.startsWith(spec.slice(0, -PREFIX_MARK.length))
    : value === spec;
}

export function ruleThatDenies(
  rules: readonly string[],
  toolName: string,
  input: Record<string, unknown>,
): string | null {
  for (const rule of rules) {
    const [, tool, spec] = RULE.exec(rule) ?? [];
    if (tool !== toolName) continue;
    if (spec === undefined) return rule;
    const field = MAIN_ARGUMENT[toolName];
    const value = field === undefined ? undefined : input[field];
    if (typeof value === 'string' && argumentMatches(spec, value)) return rule;
  }
  return null;
}

export function deniedByRuleMessage(toolName: string, rule: string): string {
  return `Permission to use ${toolName} has been denied by the project rule ${rule}.`;
}
