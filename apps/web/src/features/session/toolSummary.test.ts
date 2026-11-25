import { describe, expect, it } from 'vitest';
import { toolSummary } from './toolSummary.ts';

describe('one-line summary of a tool call', () => {
  it.each([
    ['Bash', { command: 'gh pr view 12', description: 'reads the review' }, 'gh pr view 12'],
    ['Read', { file_path: 'src/cart.ts' }, 'src/cart.ts'],
    ['Edit', { file_path: 'src/cart.ts', old_string: 'a', new_string: 'b' }, 'src/cart.ts'],
    ['Write', { file_path: 'docs/notes.md', content: 'x' }, 'docs/notes.md'],
    ['Agent', { description: 'Check the reviewers', prompt: 'long prompt' }, 'Check the reviewers'],
    ['Skill', { skill: 'deliver', args: '' }, 'deliver'],
  ])('%s shows the field that says what it does', (name, input, expected) => {
    expect(toolSummary(name, input)).toBe(expected);
  });

  it('a tool without a known field shows its name', () => {
    expect(toolSummary('WebFetch', { url: 'https://example.test' })).toBe('WebFetch');
  });

  it('a known tool whose field is missing shows its name', () => {
    expect(toolSummary('Bash', {})).toBe('Bash');
  });

  it('a known tool whose field is not text shows its name', () => {
    expect(toolSummary('Read', { file_path: 42 })).toBe('Read');
  });

  it('a known tool whose field is blank shows its name', () => {
    expect(toolSummary('Skill', { skill: '  ' })).toBe('Skill');
  });

  it('a command of several lines becomes one line', () => {
    expect(toolSummary('Bash', { command: 'git add .\n  git commit -m "x"' })).toBe(
      'git add . git commit -m "x"',
    );
  });
});
