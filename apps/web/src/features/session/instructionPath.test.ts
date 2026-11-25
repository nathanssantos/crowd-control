import { describe, expect, it } from 'vitest';
import { instructionPath } from './instructionPath.ts';

describe('path of a loaded instruction file', () => {
  it('a file of the project is shown from the project folder', () => {
    expect(instructionPath('/Users/dev/repos/shop/CLAUDE.md', '/Users/dev/repos/shop')).toBe(
      'CLAUDE.md',
    );
    expect(
      instructionPath('/Users/dev/repos/shop/.claude/rules/tests.md', '/Users/dev/repos/shop/'),
    ).toBe('.claude/rules/tests.md');
  });

  it('a file of the person is shown from the home folder', () => {
    expect(instructionPath('/Users/dev/.claude/CLAUDE.md', '/Users/dev/repos/shop')).toBe(
      '~/.claude/CLAUDE.md',
    );
    expect(instructionPath('/home/dev/.claude/CLAUDE.md', null)).toBe('~/.claude/CLAUDE.md');
  });

  it('a folder whose name only starts like the project is not the project', () => {
    expect(instructionPath('/Users/dev/repos/shop-old/CLAUDE.md', '/Users/dev/repos/shop')).toBe(
      '~/repos/shop-old/CLAUDE.md',
    );
  });

  it('a file anywhere else keeps its whole path', () => {
    expect(instructionPath('/etc/claude/managed.md', '/Users/dev/repos/shop')).toBe(
      '/etc/claude/managed.md',
    );
  });
});
