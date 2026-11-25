import { emptyWorkspace } from '@crowd-control/core';
import type { DomainEvent } from '@crowd-control/protocol';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLocation } from 'react-router';
import { createPanelStore } from '../../store/panelStore.ts';
import { attentionItem, envelopes, FIXTURE_TIME, shopStarted } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { shellActionsOfTheTest } from '../../testing/shellActions.ts';
import { ShellActionsContext } from '../shell/shellActions.ts';
import { AttentionInbox } from './AttentionInbox.tsx';
import { wantedAttentionId } from './attentionTarget.ts';

const THREE_MINUTES_LATER = new Date(Date.parse(FIXTURE_TIME) + 3 * 60 * 1000);

function raised(overrides: Parameters<typeof attentionItem>[0]): DomainEvent {
  return { type: 'attention.raised', payload: { item: attentionItem(overrides) } };
}

function WhereItLanded() {
  const location = useLocation();
  return (
    <p>
      landed on {location.pathname} asking for {wantedAttentionId(location.state) ?? 'nothing'}
    </p>
  );
}

function renderInbox(events: DomainEvent[]) {
  const store = createPanelStore();
  store.getState().seedWorkspace(emptyWorkspace());
  for (const event of envelopes([...shopStarted, ...events])) store.getState().applyEvent(event);
  const actions = shellActionsOfTheTest();
  renderWithPanel(
    <ShellActionsContext value={actions}>
      <AttentionInbox />
      <WhereItLanded />
    </ShellActionsContext>,
    { store },
  );
  return { store, actions, user: userEvent.setup({ advanceTimers: vi.advanceTimersByTime }) };
}

async function openInbox(user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
  await user.click(screen.getByRole('button', { name: /espera(m)? você/ }));
  return screen.getByRole('dialog', { name: 'Precisa de você' });
}

describe('inbox of the top bar', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: THREE_MINUTES_LATER, shouldAdvanceTime: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('with nothing waiting it says so and offers nothing to open', () => {
    renderInbox([]);
    expect(screen.getByText('Nada espera você')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('each waiting item is a link named by its session, with who asks, what and since when', async () => {
    const { user } = renderInbox([raised({ id: 'a1' })]);
    const inbox = await openInbox(user);
    const row = within(inbox).getByRole('link', { name: /Shop/ });
    expect(row).toHaveAttribute('href', '/sessions/s1');
    expect(row).toHaveTextContent('Agente do projeto');
    expect(row).toHaveTextContent('permissão');
    expect(row).toHaveTextContent('espera há 3 minutos');
  });

  it('an item raised less than a minute ago says that it just arrived', async () => {
    const justNow = new Date(THREE_MINUTES_LATER.getTime() - 20 * 1000).toISOString();
    const { user } = renderInbox([raised({ id: 'a1', createdAt: justNow })]);
    const inbox = await openInbox(user);
    expect(within(inbox).getByRole('link')).toHaveTextContent('chegou agora');
  });

  it('a question and an action the automatic mode blocked are told apart', async () => {
    const { user } = renderInbox([
      raised({ id: 'a1', kind: 'question', toolName: 'AskUserQuestion' }),
      raised({ id: 'a2', origin: 'auto_denied' }),
    ]);
    const inbox = await openInbox(user);
    const [question, blocked] = within(inbox).getAllByRole('link');
    expect(question).toHaveTextContent('pergunta');
    expect(blocked).toHaveTextContent('barrado pelo modo automático');
  });

  it('an item of a session the panel does not know is named by what it asks', async () => {
    const { user } = renderInbox([
      raised({ id: 'a1', sessionId: 'unknown', projectId: 'unknown', title: 'Merge the review' }),
    ]);
    const inbox = await openInbox(user);
    const row = within(inbox).getByRole('link', { name: /Merge the review/ });
    expect(row).toHaveAttribute('href', '/sessions/unknown');
    expect(row).not.toHaveTextContent('Shop');
  });

  it('following an item goes to its session, asks for that card and closes the inbox', async () => {
    const { user } = renderInbox([raised({ id: 'a1' }), raised({ id: 'a2' })]);
    const inbox = await openInbox(user);
    const second = within(inbox).getAllByRole('link')[1];
    if (!second) throw new Error('the inbox listed one item only');
    await user.click(second);
    expect(screen.queryByRole('dialog', { name: 'Precisa de você' })).toBeNull();
    expect(await screen.findByText('session page of the test router')).toBeInTheDocument();
  });

  it('the link carries which item to show without changing the address', () => {
    renderWithPanel(<WhereItLanded />, {
      path: '/sessions/s1',
      routePattern: '/sessions/:sessionId',
      locationState: { attentionId: 'a2' },
    });
    expect(screen.getByText('landed on /sessions/s1 asking for a2')).toBeInTheDocument();
  });

  it('an answered item leaves at once, and the last one takes the button with it', async () => {
    const { store, user } = renderInbox([raised({ id: 'a1' }), raised({ id: 'a2' })]);
    const inbox = await openInbox(user);
    expect(within(inbox).getAllByRole('link')).toHaveLength(2);
    const [first, second] = envelopes(
      [
        {
          type: 'attention.resolved',
          payload: { attentionId: 'a1', sessionId: 's1', resolution: null, reason: 'aborted' },
        },
        {
          type: 'attention.resolved',
          payload: { attentionId: 'a2', sessionId: 's1', resolution: null, reason: 'aborted' },
        },
      ],
      10,
    );
    if (!first || !second) throw new Error('fixture without the resolutions');
    act(() => {
      store.getState().applyEvent(first);
    });
    expect(screen.getByRole('button', { name: '1 pendência espera você' })).toBeInTheDocument();
    expect(within(inbox).getAllByRole('link')).toHaveLength(1);
    act(() => {
      store.getState().applyEvent(second);
    });
    expect(screen.queryByRole('dialog', { name: 'Precisa de você' })).toBeNull();
    expect(screen.getByText('Nada espera você')).toBeInTheDocument();
  });
});

describe('what a location asks to show', () => {
  it('reads the item only from a state that carries one', () => {
    expect(wantedAttentionId({ attentionId: 'a1' })).toBe('a1');
    expect(wantedAttentionId({ attentionId: 7 })).toBeNull();
    expect(wantedAttentionId({ other: 'a1' })).toBeNull();
    expect(wantedAttentionId(null)).toBeNull();
    expect(wantedAttentionId('a1')).toBeNull();
  });
});
