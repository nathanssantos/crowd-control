import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_WORK_ACTIONS } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { readProjectConfig, readWorkActions } from './project-config.ts';

function projectWith(content: string | null): string {
  const project = mkdtempSync(join(tmpdir(), 'crowd-control-config-'));
  mkdirSync(join(project, '.claude'));
  if (content !== null) writeFileSync(join(project, '.claude', 'crowd-control.json'), content);
  return project;
}

function declaring(actions: unknown[], extra: Record<string, unknown> = {}): string {
  return projectWith(JSON.stringify({ ...extra, actions }));
}

describe('the actions a project declares', () => {
  it('without the file nothing is declared and there is nothing wrong', () => {
    expect(readWorkActions(projectWith(null))).toEqual({
      declared: false,
      actions: [],
      problems: [],
    });
  });

  it('a file without actions declares none', () => {
    expect(readWorkActions(projectWith('{"heavy":[]}')).declared).toBe(false);
  });

  it('an action says its label, icon, request and where it goes', () => {
    const action = {
      label: 'Implementar',
      icon: 'build',
      request: '/implement {key}',
      to: 'new_session',
    };
    expect(readWorkActions(declaring([action]))).toEqual({
      declared: true,
      actions: [action],
      problems: [],
    });
  });

  it('only the label and the request are required', () => {
    expect(
      readWorkActions(declaring([{ label: ' Revisar ', request: ' /review ' }])).actions,
    ).toEqual([{ label: 'Revisar', icon: 'ask', request: '/review', to: 'project_agent' }]);
  });

  it('an action that is wrong is left out and named, and the others stay', () => {
    const read = readWorkActions(
      declaring([{ label: 'Sem pedido' }, { label: 'Revisar', request: '/review {key}' }]),
    );
    expect(read.actions.map((action) => action.label)).toEqual(['Revisar']);
    expect(read.problems).toMatchObject([{ code: 'invalid_action', position: 1 }]);
    expect(read.problems[0]?.detail).toContain('request');
  });

  it('an icon the panel does not know becomes the default one, and it is said', () => {
    const read = readWorkActions(declaring([{ label: 'X', request: 'y', icon: 'rocket' }]));
    expect(read.actions[0]?.icon).toBe('ask');
    expect(read.problems).toEqual([{ code: 'unknown_icon', position: 1, detail: 'rocket' }]);
  });

  it('an entry that is not an object is named by its position', () => {
    expect(
      readWorkActions(declaring(['nope', 3])).problems.map((problem) => problem.position),
    ).toEqual([1, 2]);
  });

  it('past the limit the rest is left out, and it is said', () => {
    const many = Array.from({ length: MAX_WORK_ACTIONS + 2 }, (_, index) => ({
      label: `Ação ${String(index)}`,
      request: 'x',
    }));
    const read = readWorkActions(declaring(many));
    expect(read.actions).toHaveLength(MAX_WORK_ACTIONS);
    expect(read.problems).toEqual([
      { code: 'too_many_actions', position: null, detail: String(MAX_WORK_ACTIONS + 2) },
    ]);
  });

  it('a file that is not JSON, or not an object, is a problem and not a crash', () => {
    for (const content of ['{', '[]', '"x"', '{"actions":3}']) {
      const read = readWorkActions(projectWith(content));
      expect(read).toMatchObject({ declared: false, actions: [] });
      expect(read.problems).toMatchObject([{ code: 'not_readable', position: null }]);
    }
  });

  it('what another part of the panel declares in the same file is kept', () => {
    expect(readProjectConfig(declaring([], { heavy: ['make ci'] })).config).toEqual({
      actions: [],
      heavy: ['make ci'],
    });
  });
});
