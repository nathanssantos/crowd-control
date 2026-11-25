import { act } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createPanelStore } from '../store/panelStore.ts';
import { attentionItem, envelopes, shopStarted } from '../testing/fixtures.ts';
import { renderWithPanel } from '../testing/renderWithPanel.tsx';
import { useDocumentTitle } from './useDocumentTitle.ts';

function Titled() {
  useDocumentTitle('Início');
  return null;
}

describe('title of the tab', () => {
  it('names the page and the product', () => {
    renderWithPanel(<Titled />);
    expect(document.title).toBe('Início · Crowd Control');
  });

  it('counts what waits for the person, and goes back when nothing waits', () => {
    const store = createPanelStore();
    renderWithPanel(<Titled />, { store });
    const [, , first, second, firstResolved, secondResolved] = envelopes([
      ...shopStarted,
      { type: 'attention.raised', payload: { item: attentionItem({ id: 'a1' }) } },
      { type: 'attention.raised', payload: { item: attentionItem({ id: 'a2' }) } },
      {
        type: 'attention.resolved',
        payload: { attentionId: 'a1', sessionId: 's1', resolution: null, reason: 'aborted' },
      },
      {
        type: 'attention.resolved',
        payload: { attentionId: 'a2', sessionId: 's1', resolution: null, reason: 'aborted' },
      },
    ]);
    if (!first || !second || !firstResolved || !secondResolved) {
      throw new Error('fixture without the attention events');
    }
    act(() => {
      store.getState().applyEvent(first);
      store.getState().applyEvent(second);
    });
    expect(document.title).toBe('(2) Início · Crowd Control');
    act(() => {
      store.getState().applyEvent(firstResolved);
    });
    expect(document.title).toBe('(1) Início · Crowd Control');
    act(() => {
      store.getState().applyEvent(secondResolved);
    });
    expect(document.title).toBe('Início · Crowd Control');
  });

  it('counts what the sources ask together with what the agents ask', () => {
    const store = createPanelStore();
    renderWithPanel(<Titled />, { store });
    const events = envelopes([
      ...shopStarted,
      { type: 'attention.raised', payload: { item: attentionItem({ id: 'a1' }) } },
      {
        type: 'pendings.changed',
        payload: {
          projectId: 'p1',
          pendings: [
            {
              id: 'pr-12',
              projectId: 'p1',
              source: 'code',
              kind: 'review_requested',
              reference: '#12',
              title: 'feat: supplier form',
              url: null,
              count: null,
              detail: null,
              stale: false,
            },
          ],
        },
      },
    ]);
    act(() => {
      for (const event of events) store.getState().applyEvent(event);
    });
    expect(document.title).toBe('(2) Início · Crowd Control');
  });
});
