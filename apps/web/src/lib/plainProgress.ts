import { messages } from '../messages.ts';
import { CATEGORY_ORDER, categoryOf, type ToolCategory } from './toolCategory.ts';

const words = messages.guided;

export interface ToolRun {
  name: string;
  status: 'running' | 'done' | 'failed';
}

function inWords(parts: string[]): string {
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')}${words.and}${parts.at(-1) ?? ''}`;
}

export function plainProgress(tools: ToolRun[]): string {
  const counts = new Map<ToolCategory, number>();
  for (const tool of tools) {
    const category = categoryOf(tool.name);
    counts.set(category, (counts.get(category) ?? 0) + 1);
  }
  const parts = CATEGORY_ORDER.flatMap((category) => {
    const count = counts.get(category) ?? 0;
    return count === 0 ? [] : [words.did[category](count)];
  });
  return words.progress(inWords(parts));
}

export function plainFailures(tools: ToolRun[]): string | null {
  const failed = tools.filter((tool) => tool.status === 'failed').length;
  return failed === 0 ? null : words.failed(failed);
}
