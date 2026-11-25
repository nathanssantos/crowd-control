import type { Conversation } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { conversationsMatching } from './conversationSearch.ts';

function conversation(title: string, firstPrompt: string): Conversation {
  return {
    claudeSessionId: title,
    title,
    firstPrompt,
    lastModifiedAt: '2026-11-25T12:00:00.000Z',
    createdAt: null,
    gitBranch: null,
    sizeBytes: null,
    recentlyActive: false,
    adoptedSessionId: null,
  };
}

const freight = conversation('Cálculo de frete', 'O frete do Norte sai errado');
const shelf = conversation('Texto da vitrine', 'Revisa o texto novo');

function titlesMatching(search: string): string[] {
  return conversationsMatching([freight, shelf], search).map((found) => found.title);
}

describe('search in the history of conversations', () => {
  it('an empty search keeps every conversation', () => {
    expect(titlesMatching('   ')).toEqual(['Cálculo de frete', 'Texto da vitrine']);
  });

  it('finds by the title, whatever the case and the accents', () => {
    expect(titlesMatching('CALCULO')).toEqual(['Cálculo de frete']);
  });

  it('finds by the first message too', () => {
    expect(titlesMatching('texto novo')).toEqual(['Texto da vitrine']);
  });
});
