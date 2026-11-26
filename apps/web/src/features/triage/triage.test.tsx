import type { TriageSuggestion } from '@crowd-control/protocol';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { PNG_BASE64, pngFile } from '../../testing/files.ts';
import { envelopes, FIXTURE_TIME, shopStarted } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { RequestDialog } from '../requests/RequestDialog.tsx';

function storeWith(projects: number) {
  const store = createPanelStore();
  const events = envelopes([
    ...shopStarted,
    ...(projects > 1
      ? [
          {
            type: 'project.registered' as const,
            payload: {
              project: {
                id: 'p2',
                name: 'Warehouse',
                path: '/repos/warehouse',
                createdAt: FIXTURE_TIME,
              },
            },
          },
        ]
      : []),
  ]);
  for (const event of events) store.getState().applyEvent(event);
  return store;
}

function renderDialog(suggestion: () => Promise<TriageSuggestion>, projects = 2) {
  const suggestDestination = vi.fn<ApiClient['suggestDestination']>(suggestion);
  const createRequest = vi.fn<ApiClient['createRequest']>();
  renderWithPanel(<RequestDialog onClose={vi.fn()} onAddProject={vi.fn()} />, {
    client: fakeClient({ suggestDestination, createRequest }),
    store: storeWith(projects),
  });
  return { suggestDestination, createRequest, user: userEvent.setup() };
}

afterEach(() => {
  window.localStorage.clear();
});

describe('finding the destination of a request', () => {
  it('with one project there is nothing to find', () => {
    renderDialog(() => Promise.resolve({ projectId: 'p1', reason: '', costUsd: null }), 1);
    expect(screen.queryByRole('button', { name: 'Descobrir o destino' })).toBeNull();
  });

  it('asks only when there is something to read', async () => {
    const { user } = renderDialog(() =>
      Promise.resolve({ projectId: 'p2', reason: '', costUsd: null }),
    );
    expect(screen.getByRole('button', { name: 'Descobrir o destino' })).toBeDisabled();
    expect(screen.getByText('Escreva o pedido ou anexe algo antes.')).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: 'Pedido' }), 'Fix the stock report');
    expect(screen.getByRole('button', { name: 'Descobrir o destino' })).toBeEnabled();
  });

  it('sends the text and the images, shows the suggestion with its reason, and sends nothing else', async () => {
    const { user, suggestDestination, createRequest } = renderDialog(() =>
      Promise.resolve({ projectId: 'p2', reason: 'O pedido fala do estoque.', costUsd: 0.02 }),
    );
    await user.type(screen.getByRole('textbox', { name: 'Pedido' }), 'Fix the stock report');
    fireEvent.paste(screen.getByRole('textbox', { name: 'Pedido' }), {
      clipboardData: { files: [pngFile('print.png')] },
    });
    await screen.findByRole('img', { name: 'print.png' });
    await user.click(screen.getByRole('button', { name: 'Descobrir o destino' }));
    expect(suggestDestination).toHaveBeenCalledWith({
      text: 'Fix the stock report',
      attachments: [{ name: 'print.png', mediaType: 'image/png', dataBase64: PNG_BASE64 }],
    });
    const shown = await screen.findByText('Sugestão: Warehouse');
    const note = shown.closest('[role="status"]');
    if (!(note instanceof HTMLElement)) throw new Error('the suggestion is not a status');
    expect(within(note).getByText('O pedido fala do estoque.')).toBeInTheDocument();
    expect(within(note).getByText('A leitura custou US$ 0,02.')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Projeto' })).toHaveTextContent('Shop');
    expect(createRequest).not.toHaveBeenCalled();
  });

  it('the person confirms the suggestion and only then the project changes', async () => {
    const { user, createRequest } = renderDialog(() =>
      Promise.resolve({ projectId: 'p2', reason: 'O pedido fala do estoque.', costUsd: null }),
    );
    await user.type(screen.getByRole('textbox', { name: 'Pedido' }), 'Fix the stock report');
    await user.click(screen.getByRole('button', { name: 'Descobrir o destino' }));
    await user.click(await screen.findByRole('button', { name: 'Usar este projeto' }));
    expect(screen.getByRole('combobox', { name: 'Projeto' })).toHaveTextContent('Warehouse');
    expect(screen.queryByText('Sugestão: Warehouse')).toBeNull();
    expect(createRequest).not.toHaveBeenCalled();
  });

  it('when no project fits, it says so and offers no project to use', async () => {
    const { user } = renderDialog(() =>
      Promise.resolve({ projectId: null, reason: 'Nada bate.', costUsd: null }),
    );
    await user.type(screen.getByRole('textbox', { name: 'Pedido' }), 'Something');
    await user.click(screen.getByRole('button', { name: 'Descobrir o destino' }));
    expect(
      await screen.findByText('Nenhum projeto se encaixa. Escolha o destino.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Usar este projeto' })).toBeNull();
  });

  it('a triage that fails says so, and the dialog keeps working', async () => {
    const { user } = renderDialog(() =>
      Promise.reject(new ApiError(502, 'failed', 'The triage did not answer in time.')),
    );
    await user.type(screen.getByRole('textbox', { name: 'Pedido' }), 'Something');
    await user.click(screen.getByRole('button', { name: 'Descobrir o destino' }));
    expect(await screen.findByText('Não deu para descobrir o destino.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Enviar/ })).toBeEnabled();
  });
});
