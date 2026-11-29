import type { AssistantConversations } from '@crowd-control/protocol';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useApiClient } from '../../panelContext.ts';

const CONVERSATIONS_QUERY_KEY = ['assistant', 'conversations'];
export const NEW_CONVERSATION = 'new';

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
    mutationFn: (value: string) =>
      client.assistantChooseConversation(value === NEW_CONVERSATION ? null : value),
    onSuccess: (chosen) => {
      queries.setQueryData([...CONVERSATIONS_QUERY_KEY, refreshAfter], chosen);
    },
  });
  return { conversations: conversations.data ?? null, choose };
}
