import { describe, expect, it } from 'vitest';
import { plainFailures, plainProgress } from './plainProgress.ts';
import { categoryOf } from './toolCategory.ts';

describe('what the agent did, in plain words', () => {
  it('counts each kind of work in a fixed order, joined like a sentence', () => {
    expect(
      plainProgress([
        { name: 'Bash', status: 'done' },
        { name: 'Read', status: 'done' },
        { name: 'Read', status: 'done' },
        { name: 'Edit', status: 'done' },
        { name: 'Grep', status: 'done' },
      ]),
    ).toBe('O agente leu 2 arquivos, fez 1 busca, mudou 1 arquivo e rodou 1 comando.');
  });

  it('one kind of work is one phrase, in the singular when it happened once', () => {
    expect(plainProgress([{ name: 'WebFetch', status: 'running' }])).toBe(
      'O agente consultou a internet.',
    );
    expect(
      plainProgress([
        { name: 'Write', status: 'done' },
        { name: 'Write', status: 'done' },
      ]),
    ).toBe('O agente mudou 2 arquivos.');
  });

  it('a tool it does not know is still counted, as a tool', () => {
    expect(plainProgress([{ name: 'mcp__board__move', status: 'done' }])).toBe(
      'O agente usou 1 ferramenta.',
    );
  });

  it('what did not work is said apart, and nothing when everything worked', () => {
    expect(
      plainFailures([
        { name: 'Bash', status: 'failed' },
        { name: 'Read', status: 'done' },
      ]),
    ).toBe('1 coisa não deu certo');
    expect(plainFailures([{ name: 'Read', status: 'done' }])).toBeNull();
  });

  it.each([
    ['TaskCreate', 'plan'],
    ['TodoWrite', 'plan'],
    ['NotebookEdit', 'change'],
    ['KillShell', 'command'],
    ['Glob', 'search'],
    ['Artifact', 'other'],
  ])('%s is %s work', (name, category) => {
    expect(categoryOf(name)).toBe(category);
  });
});
