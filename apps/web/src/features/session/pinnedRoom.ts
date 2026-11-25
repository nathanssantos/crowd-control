import type { AttentionItem } from '@crowd-control/protocol';

interface PinnedRoom {
  area: string;
  conversation: string;
}

const ROOM_FOR_ANY_CARDS: PinnedRoom = {
  area: 'max-h-pinned max-sm:max-h-pinned-phone',
  conversation: 'min-h-40',
};
const ROOM_FOR_ONE_QUESTION: PinnedRoom = {
  area: 'max-h-pinned-question max-sm:max-h-none',
  conversation: 'min-h-10 sm:min-h-20',
};
const ROOM_FOR_SEVERAL_QUESTIONS: PinnedRoom = {
  area: 'max-h-pinned-question max-sm:max-h-pinned-phone',
  conversation: 'min-h-10 sm:min-h-20',
};

export function roomForThePinned(attention: AttentionItem[]): PinnedRoom {
  const [only, ...others] = attention;
  if (only?.kind !== 'question' || others.length > 0) return ROOM_FOR_ANY_CARDS;
  return only.questions.length === 1 ? ROOM_FOR_ONE_QUESTION : ROOM_FOR_SEVERAL_QUESTIONS;
}
