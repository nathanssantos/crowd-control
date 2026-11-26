import type { BoardRules } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import {
  citesCard,
  moveDestinations,
  placeholdersOf,
  requestOfAction,
  sameColumn,
  sessionsCiting,
  whyNotOffered,
} from './board.ts';

const rules: BoardRules = {
  columns: [
    { name: 'ready to start', closed: null },
    { name: 'development', closed: null },
    { name: 'revisão', closed: null },
    { name: 'done', closed: 'final_status' },
  ],
  mover: 'move',
  claimPath: ['ready to start', 'development'],
  blockedBy: null,
};

describe('where a card may go', () => {
  it('every open column but the one it is in', () => {
    expect(moveDestinations(rules, 'development')).toEqual(['ready to start', 'revisão']);
  });

  it('a column name differs from another by more than case and accents', () => {
    expect(sameColumn('Revisâo', 'revisão')).toBe(true);
    expect(sameColumn('review', 'revisão')).toBe(false);
    expect(moveDestinations(rules, 'REVISAO')).toEqual(['ready to start', 'development']);
  });

  it('a board that nobody can write offers nothing', () => {
    expect(
      moveDestinations({ ...rules, mover: 'none', blockedBy: 'no_write_secret' }, 'development'),
    ).toEqual([]);
  });

  it('a board that only knows how to claim offers the end of the claim path, from a step of it', () => {
    const claiming: BoardRules = { ...rules, mover: 'claim' };
    expect(moveDestinations(claiming, 'ready to start')).toEqual(['development']);
    expect(moveDestinations(claiming, 'development')).toEqual([]);
    expect(moveDestinations(claiming, 'revisão')).toEqual([]);
  });

  it('a claim path that ends in a closed column offers nothing', () => {
    expect(
      moveDestinations(
        { ...rules, mover: 'claim', claimPath: ['development', 'done'] },
        'development',
      ),
    ).toEqual([]);
  });

  it('says why a column is not offered', () => {
    expect(whyNotOffered(rules, 'development', 'revisão')).toBeNull();
    expect(whyNotOffered(rules, 'development', 'done')).toBe('final_status');
    expect(whyNotOffered(rules, 'development', 'development')).toBe('already_there');
    expect(whyNotOffered(rules, 'development', 'somewhere')).toBe('unknown_column');
    expect(whyNotOffered({ ...rules, mover: 'claim' }, 'revisão', 'development')).toBe(
      'outside_the_claim_path',
    );
    expect(
      whyNotOffered({ ...rules, mover: 'none', blockedBy: 'provider_cannot_move' }, 'x', 'done'),
    ).toBe('provider_cannot_move');
  });
});

describe('a request that cites a card', () => {
  const card = { key: 'SHOP-3', url: 'https://example.test/t/SHOP-3' };

  it('cites it by the key, whatever the case, inside a branch name or a sentence', () => {
    expect(citesCard('Finish shop-3, please', card)).toBe(true);
    expect(citesCard('feat/SHOP-3-supplier', card)).toBe(true);
    expect(citesCard('/implement SHOP-3', card)).toBe(true);
  });

  it('cites it by the address alone', () => {
    expect(
      citesCard('see https://example.test/c/abc', { key: 'k9', url: 'https://example.test/c/abc' }),
    ).toBe(true);
  });

  it('a longer key that starts the same is another card', () => {
    expect(citesCard('Finish SHOP-31', card)).toBe(false);
    expect(citesCard('Finish XSHOP-3', card)).toBe(false);
    expect(citesCard('SHOP-31 and then SHOP-3', card)).toBe(true);
  });

  it('a card without address is only cited by its key', () => {
    expect(citesCard('https://example.test/t/other', { key: 'SHOP-3', url: null })).toBe(false);
  });

  it('a key with characters of a pattern is plain text', () => {
    expect(citesCard('a SHOPx3 here', { key: 'SHOP.3', url: null })).toBe(false);
  });

  it('gathers the sessions, the most recent request first, only of that project', () => {
    const request = (
      id: string,
      sessionId: string,
      text: string,
      createdAt: string,
      projectId = 'p1',
    ) => ({
      id,
      sessionId,
      text,
      createdAt,
      projectId,
    });
    const requests = {
      a: request('a', 's1', 'SHOP-3 first', '2026-11-25T10:00:00Z'),
      b: request('b', 's2', 'SHOP-3 in parallel', '2026-11-25T12:00:00Z'),
      c: request('c', 's1', 'again SHOP-3', '2026-11-25T11:00:00Z'),
      d: request('d', 's3', 'nothing to do with it', '2026-11-25T13:00:00Z'),
      e: request('e', 's4', 'SHOP-3 elsewhere', '2026-11-25T13:00:00Z', 'p2'),
    };
    expect(sessionsCiting(requests, { projectId: 'p1', ...card })).toEqual([
      { sessionId: 's2', requestIds: ['b'] },
      { sessionId: 's1', requestIds: ['c', 'a'] },
    ]);
  });
});

describe('the request of an action', () => {
  it('names the blanks its text has, each once, in the order they appear', () => {
    expect(placeholdersOf('/implement {key}\n{title} — {url} ({key})')).toEqual([
      'key',
      'title',
      'url',
    ]);
    expect(placeholdersOf('Tenho uma dúvida.')).toEqual([]);
    expect(placeholdersOf('{name} {key}')).toEqual(['key']);
  });

  const subject = { key: 'SHOP-3', title: 'Supplier screen', url: 'https://example.test/t/SHOP-3' };

  it('fills the key, the title and the address, every time they appear', () => {
    expect(requestOfAction('/implement {key}\n{title} — {url} ({key})', subject)).toBe(
      '/implement SHOP-3\nSupplier screen — https://example.test/t/SHOP-3 (SHOP-3)',
    );
  });

  it('a card without address leaves nothing in its place', () => {
    expect(requestOfAction('{key}\n{url}', { ...subject, url: null })).toBe('SHOP-3');
  });

  it('what the title says is never read as another placeholder nor as a pattern', () => {
    expect(requestOfAction('{title}', { ...subject, title: 'The {key} of $& and $1' })).toBe(
      'The {key} of $& and $1',
    );
  });

  it('a placeholder the panel does not know stays as it was written', () => {
    expect(requestOfAction('{key} {branch}', subject)).toBe('SHOP-3 {branch}');
  });
});
