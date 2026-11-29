import type {
  AssistantConversations,
  EventEnvelope,
  PastConversation,
} from '@crowd-control/protocol';

const CONVERSATIONS_LISTED = 10;

export function conversationsOf(
  events: readonly EventEnvelope[],
  folder: string,
): AssistantConversations {
  const started: PastConversation[] = [];
  let chosen: AssistantConversations['chosen'] = null;
  let current: string | null = null;
  for (const event of events) {
    if (event.type === 'assistant.conversation_started') {
      const { sessionId } = event.payload;
      if (!started.some((each) => each.sessionId === sessionId)) {
        started.push({ sessionId, startedAt: event.at });
      }
      current = sessionId;
    }
    if (event.type === 'assistant.conversation_chosen') {
      current = event.payload.sessionId;
      if (event.payload.folder === folder) chosen = { sessionId: event.payload.sessionId };
    }
  }
  return {
    folder,
    chosen,
    current,
    conversations: started.toReversed().slice(0, CONVERSATIONS_LISTED),
  };
}
