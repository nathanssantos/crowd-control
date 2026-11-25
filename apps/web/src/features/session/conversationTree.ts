import type { TranscriptItem } from '@crowd-control/core';
import { ESTIMATE_TOOL, HAND_OVER_TOOL } from '@crowd-control/protocol';

export interface ConversationNode {
  item: TranscriptItem;
  children: ConversationNode[];
}

const TOOLS_OF_THE_PANEL: readonly string[] = [ESTIMATE_TOOL, HAND_OVER_TOOL];

export function isToldElsewhere(item: TranscriptItem): boolean {
  return item.kind === 'tool' && item.status !== 'failed' && TOOLS_OF_THE_PANEL.includes(item.name);
}

function spawningToolOf(item: TranscriptItem): string | null {
  return 'agentToolUseId' in item ? item.agentToolUseId : null;
}

export function conversationTree(items: TranscriptItem[]): ConversationNode[] {
  const toolNodes = new Map<string, ConversationNode>();
  const roots: ConversationNode[] = [];
  for (const item of items) {
    if (isToldElsewhere(item)) continue;
    const node: ConversationNode = { item, children: [] };
    if (item.kind === 'tool') toolNodes.set(item.id, node);
    const spawningTool = spawningToolOf(item);
    const parent = spawningTool === null ? undefined : toolNodes.get(spawningTool);
    (parent ? parent.children : roots).push(node);
  }
  return roots;
}

export type ConversationSegment =
  { kind: 'node'; node: ConversationNode } | { kind: 'actions'; nodes: ConversationNode[] };

export function conversationSegments(
  nodes: ConversationNode[],
  standsAlone: (node: ConversationNode) => boolean,
): ConversationSegment[] {
  const segments: ConversationSegment[] = [];
  let run: ConversationNode[] = [];
  const closeRun = () => {
    const [only] = run;
    if (run.length > 1) segments.push({ kind: 'actions', nodes: run });
    else if (only) segments.push({ kind: 'node', node: only });
    run = [];
  };
  for (const node of nodes) {
    if (node.item.kind === 'tool' && !standsAlone(node)) {
      run.push(node);
      continue;
    }
    closeRun();
    segments.push({ kind: 'node', node });
  }
  closeRun();
  return segments;
}
