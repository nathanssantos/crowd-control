import type { OpenedConversation, ProjectConversations } from '@crowd-control/protocol';
import type { FocusedSession } from '../assistant-brain/project-conversation.ts';

export interface ProjectConversationChoice {
  list: (folder: string) => ProjectConversations;
  attach: (
    folder: string,
    choice: { sessionId: string | null; reopen?: boolean },
  ) => Promise<
    { opened: OpenedConversation | null } | { refused: 'open_elsewhere'; message: string }
  >;
  detach: (folder: string, reason: 'asked') => boolean;
  follow?: (folder: string) => void;
  followSession?: (focused: FocusedSession) => void;
  followBehind?: (folder: string) => void;
}
