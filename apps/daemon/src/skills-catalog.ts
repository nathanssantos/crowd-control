import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { SkillEntry } from '@crowd-control/protocol';

const SKILL_FILE = 'SKILL.md';
const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---/;
const FIELD = /^([\w-]+):(.*)$/;
const BLOCK_SCALAR = /^[>|][+-]?$/;
const FALSE_VALUES = new Set(['false', 'no', 'off']);

export function listSkills(projectPath: string, personalSkillsDirectory: string): SkillEntry[] {
  const personal = skillsIn(personalSkillsDirectory);
  const project = skillsIn(join(projectPath, '.claude', 'skills'));
  const personalNames = new Set(personal.map((skill) => skill.name));
  const projectNames = new Set(project.map((skill) => skill.name));
  return [
    ...personal.map((skill) => ({
      ...skill,
      source: 'personal' as const,
      alsoInProject: projectNames.has(skill.name),
    })),
    ...project
      .filter((skill) => !personalNames.has(skill.name))
      .map((skill) => ({ ...skill, source: 'project' as const, alsoInProject: false })),
  ].sort((a, b) => a.name.localeCompare(b.name));
}

type SkillHeader = Pick<SkillEntry, 'name' | 'description' | 'userInvocable'>;

function skillsIn(directory: string): SkillHeader[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .sort()
    .flatMap((folder) => {
      const file = join(directory, folder, SKILL_FILE);
      if (!isFile(file)) return [];
      const fields = frontMatterOf(readFileSync(file, 'utf8'));
      return [
        {
          name: fields.get('name') ?? folder,
          description: fields.get('description') ?? '',
          userInvocable: !FALSE_VALUES.has((fields.get('user-invocable') ?? '').toLowerCase()),
        },
      ];
    });
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

export function frontMatterOf(text: string): Map<string, string> {
  const fields = new Map<string, string>();
  const block = FRONT_MATTER.exec(text)?.[1];
  if (block === undefined) return fields;
  let openKey: string | null = null;
  for (const line of block.split(/\r?\n/)) {
    const field = /^\s/.test(line) ? null : FIELD.exec(line);
    if (field) {
      const [, key = '', value = ''] = field;
      const inline = value.trim();
      openKey = BLOCK_SCALAR.test(inline) || inline === '' ? key : null;
      fields.set(key, openKey ? '' : unquoted(inline));
    } else if (openKey && line.trim() !== '') {
      const earlier = fields.get(openKey) ?? '';
      fields.set(openKey, earlier ? `${earlier} ${line.trim()}` : line.trim());
    }
  }
  return fields;
}

function unquoted(value: string): string {
  const trimmed = value.trim();
  const quote = trimmed[0];
  if ((quote === '"' || quote === "'") && trimmed.endsWith(quote) && trimmed.length > 1) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}
