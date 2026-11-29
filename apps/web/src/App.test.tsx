import { DEFAULT_ASSISTANT_SETTINGS } from '@crowd-control/protocol';
import { emptyWorkspace } from '@crowd-control/core';
import { act, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { EventStreamHandlers } from './api/client.ts';
import { ApiError } from './api/errors.ts';
import { App } from './App.tsx';
import { createPanelStore } from './store/panelStore.ts';
import { fakeClient } from './testing/fakeClient.ts';
import { envelopes, projectRegistered, shopRegistered } from './testing/fixtures.ts';

function listeningClient() {
  const sockets: EventStreamHandlers[] = [];
  const client = fakeClient({
    workspace: () => Promise.resolve(emptyWorkspace()),
    openEvents: (_after, handlers) => {
      sockets.push(handlers);
      return { close: () => undefined };
    },
  });
  return { client, sockets };
}

afterEach(() => {
  window.history.pushState(null, '', '/');
});

describe('screens as a whole', () => {
  it('the index lists the screens of the machine, with no panel around them', async () => {
    const { client } = listeningClient();
    render(<App client={client} store={createPanelStore()} />);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Telas do Crowd Control' }),
    ).toBeInTheDocument();
    const machine = screen.getByRole('region', { name: 'Esta máquina' });
    expect(
      within(machine)
        .getAllByRole('link')
        .map((link) => [link.textContent, link.getAttribute('href')]),
    ).toEqual([
      ['Configuração desta máquina', '/setup'],
      ['Contas do Claude', '/accounts'],
      ['Configurações', '/settings'],
      ['Sessões do terminal', '/observation'],
      [DEFAULT_ASSISTANT_SETTINGS.name, '/assistant'],
    ]);
    expect(screen.getByText('Nenhum projeto ainda.')).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Novo pedido' })).toBeNull();
    expect(document.title).toBe('Telas do Crowd Control · Crowd Control');
  });

  it('each project that arrives gets its own screens, in the order of the names', async () => {
    const { client, sockets } = listeningClient();
    render(<App client={client} store={createPanelStore()} />);
    await screen.findByRole('region', { name: 'Esta máquina' });
    act(() => {
      for (const event of envelopes([...shopRegistered, projectRegistered('p2', 'Estoque')])) {
        sockets.at(-1)?.onEvent(event);
      }
    });
    const shop = screen.getByRole('region', { name: 'Shop' });
    expect(
      within(shop)
        .getAllByRole('link')
        .map((link) => [link.textContent, link.getAttribute('href')]),
    ).toEqual([
      ['Loops', '/projects/p1/loops'],
      ['Configuração do projeto', '/projects/p1/setup'],
      ['Adaptador', '/projects/p1/adapter'],
    ]);
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(['Esta máquina', 'Estoque', 'Shop']);
  });

  it('a screen opens alone at its own address', async () => {
    window.history.pushState(null, '', '/settings');
    const { client } = listeningClient();
    render(<App client={client} store={createPanelStore()} />);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Configurações' }),
    ).toBeInTheDocument();
  });

  it('an address that is not a screen goes back to the index', async () => {
    window.history.pushState(null, '', '/sessions/s1');
    const { client } = listeningClient();
    render(<App client={client} store={createPanelStore()} />);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Telas do Crowd Control' }),
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe('/');
  });

  it('a dropped connection says so above the screen', async () => {
    const { client, sockets } = listeningClient();
    render(<App client={client} store={createPanelStore()} />);
    await screen.findByRole('region', { name: 'Esta máquina' });
    act(() => {
      sockets.at(-1)?.onClose();
    });
    expect(
      await screen.findByText('Sem conexão com o serviço. Tentando de novo…'),
    ).toBeInTheDocument();
  });

  it('without the cookie of the installation it explains how to sign in', async () => {
    const client = fakeClient({
      workspace: () =>
        Promise.reject(new ApiError({ status: 401, code: 'unauthorized', message: 'No session.' })),
    });
    render(<App client={client} store={createPanelStore()} />);
    expect(
      await screen.findByRole('heading', { name: 'Você ainda não entrou' }),
    ).toBeInTheDocument();
  });
});
