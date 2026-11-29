import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  AdapterChanged,
  AdapterRefused,
  invalidFields,
  invalidFieldsAt,
  previewAdapter,
  readAdapter,
  withoutBlanks,
  writeAdapter,
} from './adapter.ts';

const FIXTURE_SKILL = fileURLToPath(new URL('../fixtures/setup-project', import.meta.url));

function projectWith(options: { schema?: boolean; adapter?: string } = {}) {
  const project = mkdtempSync(join(tmpdir(), 'crowd-control-adapter-'));
  mkdirSync(join(project, '.claude', 'skills'), { recursive: true });
  if (options.schema !== false) {
    cpSync(FIXTURE_SKILL, join(project, '.claude', 'skills', 'setup-project'), {
      recursive: true,
    });
  }
  if (options.adapter !== undefined) {
    writeFileSync(join(project, '.claude', 'projeto.json'), options.adapter);
  }
  return { project, folders: { personalSkillsDirectory: join(project, 'no-personal-skills') } };
}

function adapterOnDisk(project: string): unknown {
  return JSON.parse(readFileSync(join(project, '.claude', 'projeto.json'), 'utf8'));
}

describe('the adapter of a project', () => {
  it('is read with the schema the setup skill ships, and the version of the file', () => {
    const { project, folders } = projectWith({ adapter: '{"project":"shop"}' });
    const read = readAdapter(project, folders);
    expect(read.file).toBe('.claude/projeto.json');
    expect(read.schemaPath).toMatch(/setup-project\/projeto\.schema\.json$/);
    expect(read.schema?.properties).toHaveProperty('tasks');
    expect(read.current).toEqual({ project: 'shop' });
    expect(read.version).toMatch(/^[0-9a-f]{64}$/);
    expect(read.problems).toEqual([]);
  });

  it('without the schema nothing can be written, and the reading says there is none', () => {
    const { project, folders } = projectWith({ schema: false });
    expect(readAdapter(project, folders)).toMatchObject({ schema: null, schemaPath: null });
    expect(() => previewAdapter({ projectPath: project, folders }, { project: 'shop' })).toThrow(
      AdapterRefused,
    );
    expect(() =>
      writeAdapter(
        { projectPath: project, folders },
        { values: { project: 'shop' }, version: null },
      ),
    ).toThrow(AdapterRefused);
  });

  it('a file that is not JSON is a problem, and is never overwritten', () => {
    const { project, folders } = projectWith({ adapter: '{ broken' });
    const read = readAdapter(project, folders);
    expect(read.problems).toMatchObject([{ code: 'file_not_readable' }]);
    expect(() =>
      writeAdapter(
        { projectPath: project, folders },
        { values: { project: 'shop' }, version: read.version },
      ),
    ).toThrow(AdapterRefused);
    expect(readFileSync(join(project, '.claude', 'projeto.json'), 'utf8')).toBe('{ broken');
  });

  it('the preview is exactly the text that is written, with only what the person filled', () => {
    const { project, folders } = projectWith();
    const values = { project: 'shop', code: { provider: 'github', host: '', repositories: [] } };
    const preview = previewAdapter({ projectPath: project, folders }, values);
    expect(preview.text).toBe(
      '{\n  "project": "shop",\n  "code": {\n    "provider": "github"\n  }\n}\n',
    );
    expect(preview.invalid).toEqual([]);
    const written = writeAdapter({ projectPath: project, folders }, { values, version: null });
    expect(written.text).toBe(preview.text);
    expect(readFileSync(join(project, '.claude', 'projeto.json'), 'utf8')).toBe(preview.text);
    expect(readAdapter(project, folders).version).toBe(written.version);
  });

  it('keys the schema does not describe stay as they were, and are named', () => {
    const { project, folders } = projectWith({
      adapter: JSON.stringify({ project: 'shop', review: { roster: 'x' }, skills: { a: 1 } }),
    });
    const read = readAdapter(project, folders);
    const preview = previewAdapter({ projectPath: project, folders }, { project: 'loja' });
    expect(preview.keptKeys).toEqual(['review', 'skills']);
    writeAdapter(
      { projectPath: project, folders },
      { values: { project: 'loja' }, version: read.version },
    );
    expect(adapterOnDisk(project)).toEqual({
      review: { roster: 'x' },
      skills: { a: 1 },
      project: 'loja',
    });
  });

  it('a key of the schema the person emptied leaves the file', () => {
    const { project, folders } = projectWith({
      adapter: JSON.stringify({ project: 'shop', delivery: { base_branch: 'develop' } }),
    });
    const { version } = readAdapter(project, folders);
    writeAdapter(
      { projectPath: project, folders },
      {
        values: { project: 'shop', delivery: { base_branch: ' ' } },
        version,
      },
    );
    expect(adapterOnDisk(project)).toEqual({ project: 'shop' });
  });

  it('a file changed since it was read is not overwritten', () => {
    const { project, folders } = projectWith({ adapter: '{"project":"shop"}' });
    const { version } = readAdapter(project, folders);
    writeFileSync(join(project, '.claude', 'projeto.json'), '{"project":"other"}');
    expect(() =>
      writeAdapter({ projectPath: project, folders }, { values: { project: 'shop' }, version }),
    ).toThrow(AdapterChanged);
    expect(adapterOnDisk(project)).toEqual({ project: 'other' });
  });

  it('what does not follow the schema is named in the preview and refused on writing', () => {
    const { project, folders } = projectWith();
    const values = {
      code: { provider: 'bitbucket' },
      time_tracking: { rounding_minutes: 'fifteen' },
    };
    expect(previewAdapter({ projectPath: project, folders }, values).invalid).toEqual([
      { path: 'project', code: 'required' },
      { path: 'code.provider', code: 'not_allowed' },
      { path: 'time_tracking.rounding_minutes', code: 'wrong_type' },
    ]);
    expect(() =>
      writeAdapter({ projectPath: project, folders }, { values, version: null }),
    ).toThrow(AdapterRefused);
  });
});

describe('the rules of the schema the panel follows', () => {
  it('an object present must carry what it requires, and an absent one requires nothing', () => {
    const node = {
      type: 'object',
      properties: {
        tasks: {
          type: 'object',
          required: ['provider'],
          properties: { provider: { type: 'string' } },
        },
      },
    };
    expect(invalidFields(node, {})).toEqual([]);
    expect(invalidFields(node, { tasks: {} })).toEqual([
      { path: 'tasks.provider', code: 'required' },
    ]);
  });

  it('the items of a list follow the schema of the items', () => {
    expect(
      invalidFieldsAt(
        { type: 'array', items: { type: 'string' } },
        { value: ['a', 2], path: 'list' },
      ),
    ).toEqual([{ path: 'list[1]', code: 'wrong_type' }]);
  });

  it('blank text, empty lists and empty objects are left out, and false and zero are kept', () => {
    expect(withoutBlanks({ a: '', b: [], c: {}, d: { e: ' ' }, f: false, g: 0, h: null })).toEqual({
      f: false,
      g: 0,
    });
  });
});
