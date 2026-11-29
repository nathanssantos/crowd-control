import type { OpenedConversation, ProjectConversations } from '@crowd-control/protocol';

export interface ProjectConversationChoice {
  list: (folder: string) => ProjectConversations;
  attach: (
    folder: string,
    sessionId: string | null,
  ) => Promise<{ opened: OpenedConversation | null }>;
  detach: (folder: string, reason: 'asked') => boolean;
}
