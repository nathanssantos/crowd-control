const ESCAPED_SINGLE_QUOTE = "'\\''";

export function quotedForShell(text: string): string {
  return `'${text.replaceAll("'", ESCAPED_SINGLE_QUOTE)}'`;
}
