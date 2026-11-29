import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  ADAPTER_FILE,
  ADAPTER_SCHEMA_FILE,
  ADAPTER_SCHEMA_SKILL,
  type AdapterInvalidField,
  type AdapterPreview,
  type AdapterProblem,
  type AdapterResponse,
  type AdapterValues,
  adapterValuesSchema,
  type AdapterWritten,
  type SchemaNode,
  schemaNodeSchema,
} from '@crowd-control/protocol';
import { type SkillFolders, skillDirectoryWith } from './skill-files.ts';

const JSON_INDENT = 2;

export class AdapterRefused extends Error {
  readonly statusCode = 400;
}

export class AdapterChanged extends Error {
  readonly statusCode = 409;
}

interface Reading<Value> {
  value: Value | null;
  problem: string | null;
}

function readJson(file: string): Reading<unknown> {
  if (!existsSync(file)) return { value: null, problem: null };
  try {
    return { value: JSON.parse(readFileSync(file, 'utf8')) as unknown, problem: null };
  } catch (error) {
    return { value: null, problem: error instanceof Error ? error.message : 'unknown failure' };
  }
}

function versionOf(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function adapterFileOf(projectPath: string): string {
  return join(projectPath, ADAPTER_FILE);
}

function schemaPathOf(folders: SkillFolders, projectPath: string): string | null {
  const skill = skillDirectoryWith(folders, {
    projectPath,
    skill: ADAPTER_SCHEMA_SKILL,
    file: ADAPTER_SCHEMA_FILE,
  });
  return skill === null ? null : join(skill, ADAPTER_SCHEMA_FILE);
}

function schemaFrom(path: string | null): { schema: SchemaNode | null; problem: string | null } {
  if (path === null) return { schema: null, problem: null };
  const read = readJson(path);
  if (read.problem !== null) return { schema: null, problem: read.problem };
  const parsed = schemaNodeSchema.safeParse(read.value);
  if (!parsed.success || parsed.data.properties === undefined) {
    return { schema: null, problem: 'the schema is not an object with properties' };
  }
  return { schema: parsed.data, problem: null };
}

function currentOf(projectPath: string): {
  current: AdapterValues | null;
  version: string | null;
  problem: string | null;
} {
  const file = adapterFileOf(projectPath);
  if (!existsSync(file)) return { current: null, version: null, problem: null };
  const text = readFileSync(file, 'utf8');
  const read = readJson(file);
  const parsed = adapterValuesSchema.safeParse(read.value);
  if (read.problem !== null || !parsed.success) {
    return {
      current: null,
      version: versionOf(text),
      problem: read.problem ?? 'the file is not a JSON object',
    };
  }
  return { current: parsed.data, version: versionOf(text), problem: null };
}

export function readAdapter(projectPath: string, folders: SkillFolders): AdapterResponse {
  const schemaPath = schemaPathOf(folders, projectPath);
  const { schema, problem: schemaProblem } = schemaFrom(schemaPath);
  const { current, version, problem: fileProblem } = currentOf(projectPath);
  const problems: AdapterProblem[] = [
    ...(schemaProblem === null
      ? []
      : [{ code: 'schema_not_readable' as const, detail: schemaProblem }]),
    ...(fileProblem === null ? [] : [{ code: 'file_not_readable' as const, detail: fileProblem }]),
  ];
  return { file: ADAPTER_FILE, schema, schemaPath, current, version, problems };
}

export function withoutBlanks(value: unknown): unknown {
  if (typeof value === 'string') return value.trim() === '' ? undefined : value;
  if (Array.isArray(value)) {
    const kept = value.map(withoutBlanks).filter((entry) => entry !== undefined);
    return kept.length === 0 ? undefined : kept;
  }
  if (isRecord(value)) {
    const kept = Object.entries(value).flatMap(([key, entry]) => {
      const clean = withoutBlanks(entry);
      return clean === undefined ? [] : [[key, clean] as const];
    });
    return kept.length === 0 ? undefined : Object.fromEntries(kept);
  }
  return value === null ? undefined : value;
}

function typesOf(node: SchemaNode): string[] {
  if (node.type === undefined) return [];
  return Array.isArray(node.type) ? node.type : [node.type];
}

function hasType(value: unknown, type: string): boolean {
  switch (type) {
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return Number.isInteger(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'array':
      return Array.isArray(value);
    case 'object':
      return isRecord(value);
    default:
      return true;
  }
}

function childPath(path: string, key: string): string {
  return path === '' ? key : `${path}.${key}`;
}

export function invalidFields(node: SchemaNode, value: unknown): AdapterInvalidField[] {
  return invalidFieldsAt(node, { value, path: '' });
}

export function invalidFieldsAt(
  node: SchemaNode,
  { value, path }: { value: unknown; path: string },
): AdapterInvalidField[] {
  const types = typesOf(node);
  if (types.length > 0 && !types.some((type) => hasType(value, type))) {
    return [{ path, code: 'wrong_type' }];
  }
  if (node.enum !== undefined && !node.enum.some((allowed) => allowed === value)) {
    return [{ path, code: 'not_allowed' }];
  }
  if (Array.isArray(value) && node.items !== undefined) {
    const items = node.items;
    return value.flatMap((entry, index) =>
      invalidFieldsAt(items, { value: entry, path: `${path}[${String(index)}]` }),
    );
  }
  if (!isRecord(value) || node.properties === undefined) return [];
  const properties = node.properties;
  const missing = (node.required ?? [])
    .filter((key) => value[key] === undefined)
    .map((key): AdapterInvalidField => ({ path: childPath(path, key), code: 'required' }));
  const wrong = Object.entries(value).flatMap(([key, entry]) => {
    const child = properties[key];
    return child === undefined
      ? []
      : invalidFieldsAt(child, { value: entry, path: childPath(path, key) });
  });
  return [...missing, ...wrong];
}

function composed(
  schema: SchemaNode,
  { current, values }: { current: AdapterValues | null; values: AdapterValues },
) {
  const described = Object.keys(schema.properties ?? {});
  const kept = Object.entries(current ?? {}).filter(([key]) => !described.includes(key));
  const clean = withoutBlanks(values);
  const filled = isRecord(clean)
    ? Object.entries(clean).filter(([key]) => described.includes(key))
    : [];
  const result: AdapterValues = Object.fromEntries([...kept, ...filled]);
  return {
    result,
    keptKeys: kept.map(([key]) => key),
    invalid: invalidFields(schema, result),
    text: `${JSON.stringify(result, null, JSON_INDENT)}\n`,
  };
}

export interface AdapterTarget {
  projectPath: string;
  folders: SkillFolders;
}

function requireSchema({ projectPath, folders }: AdapterTarget): SchemaNode {
  const { schema } = schemaFrom(schemaPathOf(folders, projectPath));
  if (schema === null) throw new AdapterRefused('This project has no schema of the adapter.');
  return schema;
}

export function previewAdapter(target: AdapterTarget, values: AdapterValues): AdapterPreview {
  const schema = requireSchema(target);
  const { current } = currentOf(target.projectPath);
  const { text, keptKeys, invalid } = composed(schema, { current, values });
  return { text, keptKeys, invalid };
}

export function writeAdapter(
  target: AdapterTarget,
  body: { values: AdapterValues; version: string | null },
): AdapterWritten {
  const { projectPath } = target;
  const schema = requireSchema(target);
  const { current, version, problem } = currentOf(projectPath);
  if (version !== body.version) {
    throw new AdapterChanged('The adapter changed since it was read. Read it again.');
  }
  if (problem !== null) {
    throw new AdapterRefused('The adapter on disk is not a JSON object. Fix it by hand first.');
  }
  const { text, invalid } = composed(schema, { current, values: body.values });
  if (invalid.length > 0) {
    throw new AdapterRefused(
      `The adapter does not follow its schema: ${invalid.map((field) => field.path).join(', ')}`,
    );
  }
  const file = adapterFileOf(projectPath);
  mkdirSync(dirname(file), { recursive: true });
  const draft = `${file}.crowd-control-${String(process.pid)}`;
  writeFileSync(draft, text);
  renameSync(draft, file);
  return { text, version: versionOf(text) };
}
