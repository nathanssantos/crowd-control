import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { commandSteps } from '@crowd-control/core';
import {
  type HeavyCommand,
  heavyWorkDeclarationSchema,
  type HeavyWorkResponse,
  MACHINE_RESOURCE,
} from '@crowd-control/protocol';

export const PROJECT_PANEL_FILE = join('.claude', 'crowd-control.json');
const MAX_COMMAND_READ = 4_000;
const ANY_TEXT = '*';
const RUNS_ANOTHER_COMMAND =
  /^(?:[({]\s*|(?:time|nohup|exec|command|env|sudo|caffeinate|nice)\s+(?:-\w+\s+)*|timeout\s+\S+\s+)/;

export function readHeavyWork(projectPath: string): HeavyWorkResponse {
  const file = join(projectPath, PROJECT_PANEL_FILE);
  if (!existsSync(file)) return { commands: [], problem: null };
  try {
    const declared = heavyWorkDeclarationSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
    return { commands: declared.heavyWork, problem: null };
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'unknown failure';
    return { commands: [], problem: reason };
  }
}

export function matchesPattern(pattern: string, text: string): boolean {
  let patternAt = 0;
  let textAt = 0;
  let lastStar = -1;
  let textAfterStar = 0;
  while (textAt < text.length) {
    if (pattern[patternAt] === ANY_TEXT) {
      lastStar = patternAt;
      textAfterStar = textAt;
      patternAt += 1;
    } else if (patternAt < pattern.length && pattern[patternAt] === text[textAt]) {
      patternAt += 1;
      textAt += 1;
    } else if (lastStar !== -1) {
      patternAt = lastStar + 1;
      textAfterStar += 1;
      textAt = textAfterStar;
    } else {
      return false;
    }
  }
  while (pattern[patternAt] === ANY_TEXT) patternAt += 1;
  return patternAt === pattern.length;
}

function withoutRunners(step: string): string {
  let rest = step;
  while (RUNS_ANOTHER_COMMAND.test(rest)) rest = rest.replace(RUNS_ANOTHER_COMMAND, '');
  return rest.replace(/\s*[)}]$/, '');
}

function isCommand(pattern: string, step: string): boolean {
  return matchesPattern(pattern, step) || matchesPattern(`${pattern} ${ANY_TEXT}`, step);
}

export interface HeavyMatch {
  label: string;
  resources: string[];
}

export function heavyMatchOf(
  command: string,
  declared: readonly HeavyCommand[],
): HeavyMatch | null {
  if (declared.length === 0) return null;
  const steps = commandSteps(command.slice(0, MAX_COMMAND_READ)).map(withoutRunners);
  const matched = declared.filter((heavy) =>
    steps.some((step) => isCommand(heavy.command.replace(/\s+/g, ' '), step)),
  );
  if (matched.length === 0) return null;
  const resources = matched.flatMap((heavy) =>
    heavy.resources.length === 0 ? [MACHINE_RESOURCE] : heavy.resources,
  );
  return {
    label: matched.map((heavy) => heavy.label).join(' + '),
    resources: [...new Set(resources)].sort(),
  };
}
