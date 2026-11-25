const FILE_TOOLS: readonly string[] = ['Read', 'Edit', 'Write'];

function textField(input: Record<string, unknown>, key: string): string | null {
  const value = input[key];
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function summaryField(name: string, input: Record<string, unknown>): string | null {
  if (name === 'Bash') return textField(input, 'command');
  if (FILE_TOOLS.includes(name)) return textField(input, 'file_path');
  if (name === 'Agent') return textField(input, 'description');
  if (name === 'Skill') return textField(input, 'skill');
  if (name === 'Grep') return textField(input, 'pattern');
  return null;
}

export function toolSummary(name: string, input: Record<string, unknown>): string {
  const summary = summaryField(name, input);
  return summary === null ? name : summary.replace(/\s+/g, ' ').trim();
}
