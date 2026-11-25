import type { Conversation } from '@crowd-control/protocol';

const DIACRITICS = /\p{Diacritic}/gu;

function folded(text: string): string {
  return text.normalize('NFD').replace(DIACRITICS, '').toLowerCase();
}

export function conversationsMatching(
  conversations: Conversation[],
  search: string,
): Conversation[] {
  const wanted = folded(search.trim());
  if (wanted === '') return conversations;
  return conversations.filter(
    (conversation) =>
      folded(conversation.title).includes(wanted) ||
      folded(conversation.firstPrompt).includes(wanted),
  );
}
