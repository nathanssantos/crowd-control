import type { AssistantConversations } from '@crowd-control/protocol';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useApiClient } from '../../panelContext.ts';

const CONVERSATIONS_QUERY_KEY = ['assistant', 'conversations'];
export const NEW_CONVERSATION = 'new';
export const PROJECT_PREFIX = 'project:';
export const NEW_PROJECT_CONVERSATION = `${PROJECT_PREFIX}new`;

export function projectValueOf(sessionId: string | null): string {
  return sessionId === null ? NEW_PROJECT_CONVERSATION : `${PROJECT_PREFIX}${sessionId}`;
}

export function chosenConversationOf(conversations: AssistantConversations): string {
  const sessionId =
    conversations.chosen === null ? conversations.current : conversations.chosen.sessionId;
  return sessionId ?? NEW_CONVERSATION;
}

export function useAssistantConversations(refreshAfter: string) {
  const client = useApiClient();
  const queries = useQueryClient();
  const conversations = useQuery({
    queryKey: [...CONVERSATIONS_QUERY_KEY, refreshAfter],
    queryFn: () => client.assistantConversations(),
    retry: false,
  });
  const choose = useMutation({
    mutationFn: (value: string) => {
      if (value === NEW_PROJECT_CONVERSATION)
        return client.assistantChooseProjectConversation(null);
      if (value.startsWith(PROJECT_PREFIX)) {
        return client.assistantChooseProjectConversation(value.slice(PROJECT_PREFIX.length));
      }
      return client.assistantChooseConversation(value === NEW_CONVERSATION ? null : value);
    },
    onSuccess: (chosen) => {
      queries.setQueryData([...CONVERSATIONS_QUERY_KEY, refreshAfter], chosen);
    },
  });
  return { conversations: conversations.data ?? null, choose };
}
