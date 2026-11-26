import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HeavyCommand } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { readHeavyWork } from '../project-config.ts';
import { heavyMatchOf, matchesPattern } from './heavy-commands.ts';

const declared: HeavyCommand[] = [
  { label: 'Gate', command: 'yarn ci', resources: [] },
  { label: 'Smoke', command: 'yarn e2e', resources: ['port-8099', 'port-5433'] },
  { label: 'Build', command: './gradlew clean *build', resources: ['port-5433'] },
];

describe('a heavy command', () => {
  it.each([
    ['as it was declared', 'yarn ci'],
    ['with arguments', 'yarn ci --verbose'],
    ['after a change of folder', 'cd frontend && yarn ci'],
    ['with variables before it', 'TZ=UTC PATH="/x:$PATH" yarn ci'],
    ['with its output kept in a file', 'yarn ci > .claude/logs/ci.log 2>&1'],
    ['piped to another command', 'yarn ci 2>&1 | tail -40'],
    ['under a runner', 'time nohup yarn ci'],
    ['with a time limit', 'timeout 900 yarn ci'],
    ['inside parentheses', '(yarn ci)'],
    ['with extra spaces', 'yarn   ci'],
  ])('is recognised %s', (_how, command) => {
    expect(heavyMatchOf(command, declared)).toEqual({ label: 'Gate', resources: ['machine'] });
  });

  it.each([
    ['a command that only starts with the same letters', 'yarn circle'],
    ['a text that mentions it', 'echo "run yarn ci later"'],
    ['a search for it', 'grep "yarn ci" README.md'],
    ['another command', 'yarn test'],
    ['nothing', ''],
  ])('is not %s', (_what, command) => {
    expect(heavyMatchOf(command, declared)).toBeNull();
  });

  it('takes the resources it declares, and the whole machine when it declares none', () => {
    expect(heavyMatchOf('yarn e2e', declared)?.resources).toEqual(['port-5433', 'port-8099']);
    expect(heavyMatchOf('yarn ci', declared)?.resources).toEqual(['machine']);
  });

  it('two in the same line take what both need', () => {
    expect(heavyMatchOf('yarn ci && yarn e2e', declared)).toEqual({
      label: 'Gate + Smoke',
      resources: ['machine', 'port-5433', 'port-8099'],
    });
  });

  it('accepts any text where the pattern has an asterisk', () => {
    expect(heavyMatchOf('./gradlew clean :api:build --info', declared)?.label).toBe('Build');
    expect(heavyMatchOf('./gradlew clean test', declared)).toBeNull();
  });
});

describe('a pattern', () => {
  it.each([
    ['a*c', 'abbbc', true],
    ['a*c', 'ac', true],
    ['a*c', 'abd', false],
    ['*', '', true],
    ['', 'a', false],
    ['yarn * ci', 'yarn workspace web ci', true],
  ])('%s on "%s": %s', (pattern, text, expected) => {
    expect(matchesPattern(pattern, text)).toBe(expected);
  });

  it('with many asterisks on a long text answers right away', () => {
    const startedAt = performance.now();
    expect(matchesPattern('*a'.repeat(60) + 'b', 'a'.repeat(4000))).toBe(false);
    expect(performance.now() - startedAt).toBeLessThan(1000);
  });
});

describe('what a project declares', () => {
  function projectWith(content: string | null): string {
    const project = mkdtempSync(join(tmpdir(), 'crowd-control-heavy-'));
    if (content !== null) {
      mkdirSync(join(project, '.claude'));
      writeFileSync(join(project, '.claude', 'crowd-control.json'), content);
    }
    return project;
  }

  it('a project without the file has no heavy command', () => {
    expect(readHeavyWork(projectWith(null))).toEqual({ commands: [], problem: null });
  });

  it('a file that declares other things only has no heavy command', () => {
    expect(readHeavyWork(projectWith('{"actions":[]}'))).toEqual({ commands: [], problem: null });
  });

  it('reads the commands and the resources', () => {
    const file = JSON.stringify({ heavyWork: [{ label: 'Gate', command: 'yarn ci' }] });
    expect(readHeavyWork(projectWith(file)).commands).toEqual([
      { label: 'Gate', command: 'yarn ci', resources: [] },
    ]);
  });

  it.each([
    ['not json', 'oops'],
    ['a command without a name', '{"heavyWork":[{"command":"yarn ci"}]}'],
    ['an empty pattern', '{"heavyWork":[{"label":"Gate","command":" "}]}'],
  ])('says what is wrong with a file that is %s', (_what, content) => {
    const read = readHeavyWork(projectWith(content));
    expect(read.commands).toEqual([]);
    expect(read.problem).not.toBeNull();
  });
});
