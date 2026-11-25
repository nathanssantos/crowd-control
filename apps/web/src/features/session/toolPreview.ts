import { messages } from '../../messages.ts';

export type PreviewKind = 'code' | 'removed' | 'added' | 'text';

export interface PreviewBlock {
  kind: PreviewKind;
  label: string | null;
  text: string;
}

const PREVIEW_LINES = 12;
const ELLIPSIS = '…';

function textField(input: Record<string, unknown>, key: string): string | null {
  const value = input[key];
  return typeof value === 'string' && value !== '' ? value : null;
}

export function clippedLines(text: string, limit = PREVIEW_LINES): string {
  const lines = text.split('\n');
  return lines.length <= limit ? text : [...lines.slice(0, limit), ELLIPSIS].join('\n');
}

function block(kind: PreviewKind, label: string | null, text: string | null): PreviewBlock[] {
  return text === null ? [] : [{ kind, label, text: clippedLines(text) }];
}

export function toolPreview(name: string, input: Record<string, unknown>): PreviewBlock[] {
  switch (name) {
    case 'Bash':
      return block('code', null, textField(input, 'command'));
    case 'Read':
      return block('code', null, textField(input, 'file_path'));
    case 'Edit':
      return [
        ...block('code', null, textField(input, 'file_path')),
        ...block('removed', messages.session.removedLines, textField(input, 'old_string')),
        ...block('added', messages.session.addedLines, textField(input, 'new_string')),
      ];
    case 'Write':
      return [
        ...block('code', null, textField(input, 'file_path')),
        ...block('added', messages.session.fileContent, textField(input, 'content')),
      ];
    case 'Grep':
      return [
        ...block('code', null, textField(input, 'pattern')),
        ...block('code', null, textField(input, 'path') ?? textField(input, 'glob')),
      ];
    case 'Agent':
      return block('text', messages.session.agentPrompt, textField(input, 'prompt'));
    case 'Skill':
      return block(
        'code',
        null,
        [textField(input, 'skill'), textField(input, 'args')].filter(Boolean).join(' ') || null,
      );
    default:
      return [];
  }
}
