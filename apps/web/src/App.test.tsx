import { emptyWorkspace } from '@crowd-control/core';
import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { EventStreamHandlers } from './api/client.ts';
import { ApiError } from './api/errors.ts';
import { App } from './App.tsx';
import { createPanelStore } from './store/panelStore.ts';
import { fakeClient } from './testing/fakeClient.ts';
import { attentionItem, envelopes, shopStarted } from './testing/fixtures.ts';

describe('panel as a whole', () => {
  it('loads the workspace, listens to the events and shows what waits on the home page', async () => {
    const sockets: EventStreamHandlers[] = [];
    const client = fakeClient({
      workspace: () => Promise.resolve(emptyWorkspace()),
      openEvents: (_after, handlers) => {
        sockets.push(handlers);
        return { close: () => undefined };
      },
    });
    render(<App client={client} store={createPanelStore()} />);
    expect(await screen.findByText('Nada espera você agora')).toBeInTheDocument();
    const live = envelopes([
      ...shopStarted,
      { type: 'attention.raised', payload: { item: attentionItem() } },
    ]);
    act(() => {
      for (const event of live) sockets.at(-1)?.onEvent(event);
    });
    expect(await screen.findByRole('article', { name: 'Leave draft' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1 pendência espera você' })).toBeInTheDocument();
  });

  it('without the cookie of the installation it explains how to sign in', async () => {
    const client = fakeClient({
      workspace: () => Promise.reject(new ApiError(401, 'unauthorized', 'No session.')),
    });
    render(<App client={client} store={createPanelStore()} />);
    expect(
      await screen.findByRole('heading', { name: 'Você ainda não entrou' }),
    ).toBeInTheDocument();
  });
});
