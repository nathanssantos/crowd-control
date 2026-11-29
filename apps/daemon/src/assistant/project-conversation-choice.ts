import type { OpenedConversation, ProjectConversations } from '@crowd-control/protocol';

export interface ProjectConversationChoice {
  list: (folder: string) => ProjectConversations;
  attach: (
    folder: string,
    sessionId: string | null,
    choice?: { reopen?: boolean },
  ) => Promise<
    { opened: OpenedConversation | null } | { refused: 'open_elsewhere'; message: string }
  >;
  detach: (folder: string, reason: 'asked') => boolean;
}
