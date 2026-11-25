import type { SkillEntry } from '@crowd-control/protocol';

const TYPED_COMMAND = /^\/(\S*)$/;

export function typedSkillPrefix(text: string): string | null {
  return TYPED_COMMAND.exec(text)?.[1] ?? null;
}

export function skillsMatching(skills: SkillEntry[], prefix: string): SkillEntry[] {
  const wanted = prefix.toLowerCase();
  return skills
    .filter((skill) => skill.userInvocable && skill.name.toLowerCase().startsWith(wanted))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function skillCommand(skill: Pick<SkillEntry, 'name'>): string {
  return `/${skill.name} `;
}
