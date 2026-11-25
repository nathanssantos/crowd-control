import type { AttentionItem } from '@crowd-control/protocol';
import { messages } from '../../messages.ts';

export type PermissionDetailKind = 'command' | 'file' | 'input';

export interface PermissionDetail {
  kind: PermissionDetailKind;
  text: string;
}

const FILE_TOOLS: readonly string[] = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'];
const JSON_INDENT = 2;

function textField(input: Record<string, unknown>, key: string): string | null {
  const value = input[key];
  return typeof value === 'string' && value !== '' ? value : null;
}

export function permissionDetail(
  item: Pick<AttentionItem, 'toolName' | 'input'>,
): PermissionDetail {
  const command = item.toolName === 'Bash' ? textField(item.input, 'command') : null;
  if (command !== null) return { kind: 'command', text: command };
  const filePath = FILE_TOOLS.includes(item.toolName)
    ? (textField(item.input, 'file_path') ?? textField(item.input, 'notebook_path'))
    : null;
  if (filePath !== null) return { kind: 'file', text: filePath };
  return { kind: 'input', text: JSON.stringify(item.input, null, JSON_INDENT) };
}

export function isBlockedByAutoMode(item: Pick<AttentionItem, 'origin'>): boolean {
  return item.origin === 'auto_denied';
}

export function reasonToShow(
  item: Pick<AttentionItem, 'reason' | 'description' | 'origin'>,
): string | null {
  const reason = item.reason?.trim() ?? '';
  if (reason === '' || isBlockedByAutoMode(item)) return null;
  return reason === item.description.trim() ? null : reason;
}

export function attentionTitle(
  item: Pick<AttentionItem, 'kind' | 'title' | 'toolName' | 'origin'>,
): string {
  if (isBlockedByAutoMode(item)) return messages.attention.autoDeniedTitle;
  if (item.title !== '') return item.title;
  if (item.kind === 'question') return messages.attention.questionFallbackTitle;
  return (
    messages.attention.permissionTitles[item.toolName] ?? messages.attention.permissionFallbackTitle
  );
}

const MCP_TOOL = /^mcp__([^_]+(?:_[^_]+)*)__(.+)$/;
const PATH_SEPARATOR = /[\\/]/u;
const CREATES_A_FILE: readonly string[] = ['Write'];

function fileNameOf(path: string): string {
  return path.split(PATH_SEPARATOR).filter(Boolean).at(-1) ?? path;
}

export function plainConsequence(item: Pick<AttentionItem, 'toolName' | 'input'>): string {
  const will = messages.guided.willDo;
  const detail = permissionDetail(item);
  if (detail.kind === 'command') return will.command;
  if (detail.kind === 'file') {
    const name = fileNameOf(detail.text);
    return CREATES_A_FILE.includes(item.toolName) ? will.createFile(name) : will.changeFile(name);
  }
  if (item.toolName === 'WebFetch') return will.openPage;
  if (item.toolName === 'WebSearch') return will.searchWeb;
  const [, service, tool] = MCP_TOOL.exec(item.toolName) ?? [];
  if (service !== undefined && tool !== undefined) return will.useService(tool, service);
  return will.useTool(item.toolName);
}
