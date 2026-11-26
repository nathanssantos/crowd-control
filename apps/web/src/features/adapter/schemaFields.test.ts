import type { SchemaNode } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import {
  describedValues,
  fromLines,
  kindOf,
  labelOfPath,
  linesOf,
  numberFrom,
  stepsOf,
} from './schemaFields.ts';

const SCHEMA: SchemaNode = {
  type: 'object',
  properties: {
    project: { type: 'string', title: 'Projeto' },
    code: {
      type: 'object',
      title: 'Hospedagem',
      description: 'Onde moram as revisões.',
      properties: { provider: { type: 'string', title: 'Serviço', enum: ['github', 'gitlab'] } },
    },
    delivery: { type: 'object', properties: { gates: { type: 'object' } } },
  },
};

describe('a form made from the schema of the adapter', () => {
  it.each([
    [{ type: 'object', properties: {} }, 'group'],
    [{ type: 'string', enum: ['a'] }, 'choice'],
    [{ type: 'array', items: { type: 'string' } }, 'lines'],
    [{ type: 'string' }, 'text'],
    [{ type: 'integer' }, 'number'],
    [{ type: 'boolean' }, 'yes-no'],
    [{ type: 'object' }, 'json'],
    [{ type: 'array', items: { type: 'object' } }, 'json'],
    [{}, 'json'],
  ] as [SchemaNode, string][])('%j is edited as %s', (node, kind) => {
    expect(kindOf(node)).toBe(kind);
  });

  it('the loose fields of the top make one first step, and each block is a step of its own', () => {
    expect(stepsOf(SCHEMA, 'Geral')).toEqual([
      { id: 'general', title: 'Geral', description: null, keys: ['project'] },
      { id: 'code', title: 'Hospedagem', description: 'Onde moram as revisões.', keys: ['code'] },
      { id: 'delivery', title: 'delivery', description: null, keys: ['delivery'] },
    ]);
  });

  it('the form starts from what the file has, only where the schema describes it', () => {
    expect(describedValues(SCHEMA, { project: 'shop', review: { x: 1 } })).toEqual({
      project: 'shop',
    });
    expect(describedValues(SCHEMA, null)).toEqual({});
  });

  it('a path is named by the titles of the schema', () => {
    expect(labelOfPath(SCHEMA, 'code.provider')).toBe('Hospedagem › Serviço');
    expect(labelOfPath(SCHEMA, 'delivery.gates')).toBe('delivery › gates');
  });

  it('a list is one line per entry, and blank lines are dropped', () => {
    expect(linesOf(['a', 'b'])).toBe('a\nb');
    expect(fromLines(' a \n\n b\n')).toEqual(['a', 'b']);
  });

  it('a number is read with a comma or a dot, and what is not a number stays as typed', () => {
    expect(numberFrom('15')).toBe(15);
    expect(numberFrom('1,5')).toBe(1.5);
    expect(numberFrom('fifteen')).toBe('fifteen');
    expect(numberFrom(' ')).toBe('');
  });
});
