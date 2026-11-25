import type { AdapterValues, SchemaNode } from '@crowd-control/protocol';

export type FieldKind = 'group' | 'lines' | 'choice' | 'text' | 'number' | 'yes-no' | 'json';

function typesOf(node: SchemaNode): string[] {
  if (node.type === undefined) return [];
  return Array.isArray(node.type) ? node.type : [node.type];
}

export function kindOf(node: SchemaNode): FieldKind {
  const types = typesOf(node);
  if (types.includes('object') && node.properties !== undefined) return 'group';
  if (node.enum !== undefined) return 'choice';
  if (
    types.includes('array') &&
    node.items !== undefined &&
    typesOf(node.items).includes('string')
  ) {
    return 'lines';
  }
  if (types.length === 1 && types[0] === 'string') return 'text';
  if (types.length === 1 && (types[0] === 'integer' || types[0] === 'number')) return 'number';
  if (types.length === 1 && types[0] === 'boolean') return 'yes-no';
  return 'json';
}

export interface AdapterStep {
  id: string;
  title: string;
  description: string | null;
  keys: string[];
}

const GENERAL_STEP = 'general';

export function stepsOf(schema: SchemaNode, generalTitle: string): AdapterStep[] {
  const properties = Object.entries(schema.properties ?? {});
  const general = properties.filter(([, node]) => kindOf(node) !== 'group').map(([key]) => key);
  const blocks = properties
    .filter(([, node]) => kindOf(node) === 'group')
    .map(([key, node]) => ({
      id: key,
      title: node.title ?? key,
      description: node.description ?? null,
      keys: [key],
    }));
  return general.length === 0
    ? blocks
    : [{ id: GENERAL_STEP, title: generalTitle, description: null, keys: general }, ...blocks];
}

export function describedValues(schema: SchemaNode, current: AdapterValues | null): AdapterValues {
  const described = Object.keys(schema.properties ?? {});
  return Object.fromEntries(
    Object.entries(current ?? {}).filter(([key]) => described.includes(key)),
  );
}

export function labelOfPath(schema: SchemaNode, path: string): string {
  const names: string[] = [];
  let node: SchemaNode | undefined = schema;
  for (const part of path.split('.')) {
    const [key = part] = part.split('[');
    node = node?.properties?.[key];
    names.push(node?.title ?? key);
  }
  return names.join(' › ');
}

export function linesOf(value: unknown): string {
  return Array.isArray(value) ? value.filter((entry) => typeof entry === 'string').join('\n') : '';
}

export function fromLines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

export function numberFrom(text: string): number | string {
  const trimmed = text.trim();
  if (trimmed === '') return '';
  const parsed = Number(trimmed.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : trimmed;
}
