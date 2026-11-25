import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { oversizedPngFile, PNG_BASE64, pngFile } from '../../testing/files.ts';
import { envelopes, FIXTURE_TIME, shopStarted } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { RequestDialog } from './RequestDialog.tsx';

function storeWithProjects() {
  const store = createPanelStore();
  const events = envelopes([
    ...shopStarted,
    {
      type: 'project.registered',
      payload: {
        project: { id: 'p2', name: 'Warehouse', path: '/repos/warehouse', createdAt: FIXTURE_TIME },
      },
    },
  ]);
  for (const event of events) store.getState().applyEvent(event);
  return store;
}

function renderDialog(path = '/') {
  const createRequest = vi
    .fn<ApiClient['createRequest']>()
    .mockResolvedValue({ requestId: 'r9', sessionId: 's9' });
  const onClose = vi.fn<() => void>();
  const onAddProject = vi.fn<() => void>();
  renderWithPanel(<RequestDialog onClose={onClose} onAddProject={onAddProject} />, {
    client: fakeClient({ createRequest }),
    store: storeWithProjects(),
    path,
    routePattern: path === '/' ? '/' : '/sessions/:sessionId',
  });
  return { createRequest, onClose, onAddProject, user: userEvent.setup() };
}

afterEach(() => {
  window.localStorage.clear();
});

describe('new request dialog', () => {
  it('opened from a card, it comes with that project chosen and the text of the card', () => {
    renderWithPanel(
      <RequestDialog
        onClose={() => undefined}
        onAddProject={() => undefined}
        draft={{ projectId: 'p2', text: 'SHOP-3 — Supplier screen\nhttps://example.test/t/SHOP-3' }}
      />,
      { client: fakeClient(), store: storeWithProjects() },
    );
    expect(screen.getByRole('textbox', { name: 'Pedido' })).toHaveValue(
      'SHOP-3 — Supplier screen\nhttps://example.test/t/SHOP-3',
    );
    expect(screen.getByRole('combobox', { name: 'Projeto' })).toHaveTextContent('Warehouse');
  });

  it('opens with the focus in the request field', () => {
    renderDialog();
    expect(screen.getByRole('textbox', { name: 'Pedido' })).toHaveFocus();
  });

  it('Cmd+Enter sends the request to the project agent and opens the session', async () => {
    const { createRequest, onClose, user } = renderDialog();
    await user.type(screen.getByRole('textbox', { name: 'Pedido' }), 'Finish this');
    await user.keyboard('{Meta>}{Enter}{/Meta}');
    expect(createRequest).toHaveBeenCalledWith({
      projectId: 'p1',
      text: 'Finish this',
      target: { kind: 'main' },
      attachments: [],
    });
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('Ctrl+Enter sends too', async () => {
    const { createRequest, user } = renderDialog();
    await user.type(screen.getByRole('textbox', { name: 'Pedido' }), 'Finish this');
    await user.keyboard('{Control>}{Enter}{/Control}');
    expect(createRequest).toHaveBeenCalledTimes(1);
  });

  it('Enter alone breaks the line and does not send', async () => {
    const { createRequest, user } = renderDialog();
    await user.type(screen.getByRole('textbox', { name: 'Pedido' }), 'first{Enter}second');
    expect(createRequest).not.toHaveBeenCalled();
  });

  it('a new parallel session is asked for when that destination is chosen', async () => {
    const { createRequest, user } = renderDialog();
    await user.type(screen.getByRole('textbox', { name: 'Pedido' }), 'Check the cart');
    await user.click(screen.getByRole('radio', { name: 'Sessão nova, em paralelo' }));
    await user.click(screen.getByRole('button', { name: /Enviar/ }));
    expect(createRequest).toHaveBeenCalledWith(
      expect.objectContaining({ target: { kind: 'new' } }),
    );
  });

  it('an image pasted anywhere in the dialog is sent as base64', async () => {
    const { createRequest, user } = renderDialog();
    fireEvent.paste(screen.getByRole('radio', { name: 'Agente do projeto' }), {
      clipboardData: { files: [pngFile()] },
    });
    expect(await screen.findByRole('img', { name: 'print.png' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Enviar/ }));
    expect(createRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        attachments: [{ name: 'print.png', mediaType: 'image/png', dataBase64: PNG_BASE64 }],
      }),
    );
  });

  it('an oversized image pasted in the dialog is refused with a message', async () => {
    renderDialog();
    fireEvent.paste(screen.getByRole('textbox', { name: 'Pedido' }), {
      clipboardData: { files: [oversizedPngFile()] },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('A imagem passa de 10 MB.');
  });

  it('sending stays disabled while there is neither text nor attachment', () => {
    renderDialog();
    expect(screen.getByRole('button', { name: /Enviar/ })).toBeDisabled();
  });

  it('the project of the session being viewed comes selected', () => {
    window.localStorage.setItem('crowd-control:last-project', 'p2');
    renderDialog('/sessions/s1');
    expect(screen.getByRole('combobox', { name: 'Projeto' })).toHaveTextContent('Shop');
  });

  it('outside a session the last project used comes selected', () => {
    window.localStorage.setItem('crowd-control:last-project', 'p2');
    renderDialog();
    expect(screen.getByRole('combobox', { name: 'Projeto' })).toHaveTextContent('Warehouse');
  });

  it('a last project that no longer exists falls back to the first project', () => {
    window.localStorage.setItem('crowd-control:last-project', 'gone');
    renderDialog();
    expect(screen.getByRole('combobox', { name: 'Projeto' })).toHaveTextContent('Shop');
  });

  it('the project that received the request is remembered as the last one used', async () => {
    const { user } = renderDialog();
    await user.click(screen.getByRole('combobox', { name: 'Projeto' }));
    await user.click(await screen.findByRole('option', { name: 'Warehouse' }));
    await user.type(screen.getByRole('textbox', { name: 'Pedido' }), 'Count the stock');
    await user.click(screen.getByRole('button', { name: /Enviar/ }));
    await waitFor(() => {
      expect(window.localStorage.getItem('crowd-control:last-project')).toBe('p2');
    });
  });

  it('after the request is accepted the panel goes to its session', async () => {
    const { user } = renderDialog();
    await user.type(screen.getByRole('textbox', { name: 'Pedido' }), 'Finish this');
    await user.click(screen.getByRole('button', { name: /Enviar/ }));
    expect(await screen.findByText('session page of the test router')).toBeInTheDocument();
  });

  it('without a project the dialog explains why and offers to add one', async () => {
    const onAddProject = vi.fn<() => void>();
    renderWithPanel(<RequestDialog onClose={vi.fn<() => void>()} onAddProject={onAddProject} />);
    expect(screen.getByText('Ainda não há projeto')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Enviar/ })).toBeNull();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Adicionar projeto' }));
    expect(onAddProject).toHaveBeenCalledTimes(1);
  });
});
