import {
  getSessionInfo,
  getSessionMessages,
  listSessions,
  type SDKMessage,
  type SessionMessage,
} from '@anthropic-ai/claude-agent-sdk';
import type { DomainEvent } from '@crowd-control/protocol';
import type { ConversationInfo, HistoryRequest } from './runtime.ts';
import { createSdkMessageMapper } from './sdk-message-mapper.ts';

const CONVERSATION_LIST_LIMIT = 200;
export const MAX_HISTORY_TEXT_CHARS = 4_000;
const TITLE_LENGTH = 120;

const EPOCH_MILLISECONDS_THRESHOLD = 1_000_000_000_000;

export async function listConversations(directory: string): Promise<ConversationInfo[]> {
  const sessions = await listSessions({ dir: directory, limit: CONVERSATION_LIST_LIMIT });
  return sessions
    .filter((session) => session.archived !== true)
    .sort((a, b) => b.lastModified - a.lastModified)
    .map((session) => ({
      claudeSessionId: session.sessionId,
      title: clip(session.customTitle ?? (session.summary || session.firstPrompt || '')),
      firstPrompt: clip(session.firstPrompt ?? ''),
      lastModifiedAt: asIsoTime(session.lastModified),
      createdAt: session.createdAt === undefined ? null : asIsoTime(session.createdAt),
      gitBranch: session.gitBranch ?? null,
      sizeBytes: session.fileSize ?? null,
    }));
}

export async function conversationTitle(
  directory: string,
  claudeSessionId: string,
): Promise<string | null> {
  const session = await getSessionInfo(claudeSessionId, { dir: directory });
  if (!session) return null;
  return clip(session.customTitle ?? (session.summary || session.firstPrompt || '')) || null;
}

export async function readHistory(request: HistoryRequest): Promise<DomainEvent[]> {
  const messages = await getSessionMessages(request.claudeSessionId, { dir: request.directory });
  return historyEvents(request.sessionId, messages, request.limit);
}

export function historyEvents(
  sessionId: string,
  messages: SessionMessage[],
  limit: number,
): DomainEvent[] {
  const recent = messages.slice(-limit);
  const mapper = createSdkMessageMapper(sessionId);
  const events: DomainEvent[] = [
    {
      type: 'session.notice',
      payload: {
        sessionId,
        code: 'history_imported',
        level: 'info',
        text: `${String(recent.length)}/${String(messages.length)}`,
      },
    },
  ];
  for (const message of recent) {
    if (message.type === 'system') continue;
    const said = message.type === 'user' ? textOfPerson(message) : null;
    if (said !== null) {
      events.push({
        type: 'message.user',
        payload: {
          sessionId,
          messageId: message.uuid,
          requestId: null,
          text: said,
          attachments: [],
        },
      });
      continue;
    }
    events.push(...mapper.map(message as unknown as SDKMessage));
  }
  return events;
}

function textOfPerson(message: SessionMessage): string | null {
  if (message.parent_tool_use_id !== null) return null;
  const content = isRecord(message.message) ? message.message.content : undefined;
  if (typeof content === 'string') return clipHistory(content);
  if (!Array.isArray(content)) return null;
  const blocks = content.filter(isRecord);
  if (blocks.some((block) => typeof block.tool_use_id === 'string')) return null;
  const text = blocks
    .map((block) => {
      if (block.type === 'text' && typeof block.text === 'string') return block.text;
      return block.type === 'image' ? '[image]' : '';
    })
    .filter((part) => part.length > 0)
    .join('\n');
  return text.length > 0 ? clipHistory(text) : null;
}

function clipHistory(text: string): string {
  return text.length > MAX_HISTORY_TEXT_CHARS ? `${text.slice(0, MAX_HISTORY_TEXT_CHARS)}…` : text;
}

function clip(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > TITLE_LENGTH ? `${flat.slice(0, TITLE_LENGTH - 1)}…` : flat;
}

function asIsoTime(epoch: number): string {
  return new Date(epoch < EPOCH_MILLISECONDS_THRESHOLD ? epoch * 1000 : epoch).toISOString();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
