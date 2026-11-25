import { type HeavyCommand, type HeavyWork, MACHINE_RESOURCE } from '@crowd-control/protocol';

const WORTH_TELLING_MS = 1000 * 10; // 10 s
const MINUTE_MS = 1000 * 60; // 1 min

function declaredLine(command: HeavyCommand): string {
  const needs = command.resources.length === 0 ? [MACHINE_RESOURCE] : command.resources;
  return `- ${command.label}: \`${command.command}\` (needs ${needs.join(', ')})`;
}

export function heavyWorkInstructions(commands: readonly HeavyCommand[]): string | null {
  if (commands.length === 0) return null;
  return [
    '# Crowd Control: heavy work runs one at a time on this machine',
    'This project declares these commands as heavy:',
    ...commands.map(declaredLine),
    'Other sessions, of this project and of others, may need the same things. The panel holds your call before it runs and lets it go when what it needs is free. The person sees what is in line and who holds what.',
    'So just run the command. Never sleep, poll, retry or look for a free moment before it, and never ask the person to wait: a held call costs no tokens and no time of its own limit. Run it as a command of its own, not inside a script that hides its name.',
  ].join('\n');
}

export function heldCallNote(work: Pick<HeavyWork, 'label'>, heldMs: number): string | null {
  if (heldMs < WORTH_TELLING_MS) return null;
  const minutes = Math.max(1, Math.round(heldMs / MINUTE_MS));
  return `Crowd Control held this call for about ${String(minutes)} min, until other heavy work of this machine ended (${work.label}). That wait is not part of how long the command takes.`;
}
