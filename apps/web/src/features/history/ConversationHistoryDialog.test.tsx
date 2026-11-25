import type { Conversation } from '@crowd-control/protocol';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { ConversationHistoryDialog } from './ConversationHistoryDialog.tsx';

function conversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    claudeSessionId: 'c1',
    title: 'Supplier form',
    firstPrompt: 'Fix the supplier form',
    lastModifiedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    createdAt: null,
    gitBranch: 'feat/supplier',
    sizeBytes: 184000,
    recentlyActive: false,
    adoptedSessionId: null,
    ...overrides,
  };
}

const releaseChecks = conversation({
  claudeSessionId: 'c2',
  title: 'Release checks in parallel',
  firstPrompt: 'Run the gates',
  lastModifiedAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
  gitBranch: null,
  sizeBytes: null,
});

function renderHistory(conversations: Conversation[], overrides: Partial<ApiClient> = {}) {
  const adoptConversation = vi
    .fn<ApiClient['adoptConversation']>()
    .mockResolvedValue({ sessionId: 's9' });
  const onClose = vi.fn<() => void>();
  renderWithPanel(<ConversationHistoryDialog projectId="p1" onClose={onClose} />, {
    client: fakeClient({
      conversations: () => Promise.resolve(conversations),
      adoptConversation,
      ...overrides,
    }),
  });
  return { adoptConversation, onClose, user: userEvent.setup() };
}

async function listed(title: string): Promise<HTMLElement> {
  return screen.findByRole('radio', { name: title });
}

describe('history of conversations of a project', () => {
  it('lists each conversation with when it changed, its branch and its size', async () => {
    renderHistory([conversation(), releaseChecks]);
    const dialog = await screen.findByRole('dialog', { name: 'Histórico de conversas' });
    expect(await listed('Supplier form')).toBeInTheDocument();
    expect(within(dialog).getByText(/^há 2 horas/)).toBeInTheDocument();
    expect(within(dialog).getByText('feat/supplier')).toBeInTheDocument();
    expect(within(dialog).getByText('184 kB')).toBeInTheDocument();
    expect(within(dialog).getByText(/^há 3 dias/)).toBeInTheDocument();
    expect(within(dialog).getByRole('radio', { name: 'Release checks in parallel' })).toBeVisible();
  });

  it('a conversation without title is listed by its first message', async () => {
    renderHistory([conversation({ title: '' })]);
    expect(await listed('Fix the supplier form')).toBeInTheDocument();
  });

  it('the search keeps the conversations whose title or first message has the text', async () => {
    const { user } = renderHistory([conversation(), releaseChecks]);
    await listed('Supplier form');
    await user.type(screen.getByRole('searchbox', { name: 'Buscar conversa' }), 'gates');
    expect(screen.queryByRole('radio', { name: 'Supplier form' })).toBeNull();
    expect(screen.getByRole('radio', { name: 'Release checks in parallel' })).toBeInTheDocument();
  });

  it('a search that matches nothing says so', async () => {
    const { user } = renderHistory([conversation()]);
    await listed('Supplier form');
    await user.type(screen.getByRole('searchbox', { name: 'Buscar conversa' }), 'nothing like it');
    expect(screen.getByText('Nenhuma conversa bate com a busca.')).toBeInTheDocument();
  });

  it('nothing can be opened before a conversation is chosen', async () => {
    renderHistory([conversation()]);
    await listed('Supplier form');
    expect(screen.getByRole('button', { name: 'Abrir no painel' })).toBeDisabled();
    expect(screen.queryByRole('radio', { name: 'Continuar esta conversa' })).toBeNull();
  });

  it('continuing is the choice offered first, as the agent of the project', async () => {
    const { adoptConversation, onClose, user } = renderHistory([conversation()]);
    await user.click(await listed('Supplier form'));
    expect(screen.getByRole('radio', { name: 'Continuar esta conversa' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Tornar o agente do projeto' })).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Abrir no painel' }));
    expect(adoptConversation).toHaveBeenCalledWith('p1', {
      claudeSessionId: 'c1',
      mode: 'continue',
      main: true,
    });
    expect(await screen.findByText('session page of the test router')).toBeInTheDocument();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a copy that is not the agent of the project is asked for as chosen', async () => {
    const { adoptConversation, user } = renderHistory([conversation()]);
    await user.click(await listed('Supplier form'));
    await user.click(screen.getByRole('radio', { name: 'Criar uma cópia' }));
    await user.click(screen.getByRole('checkbox', { name: 'Tornar o agente do projeto' }));
    await user.click(screen.getByRole('button', { name: 'Abrir no painel' }));
    expect(adoptConversation).toHaveBeenCalledWith('p1', {
      claudeSessionId: 'c1',
      mode: 'fork',
      main: false,
    });
  });

  it('a conversation changed moments ago warns and comes with the copy chosen', async () => {
    const { user } = renderHistory([conversation({ recentlyActive: true })]);
    await user.click(await listed('Supplier form'));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Esta conversa foi alterada há instantes e pode estar aberta em outro lugar.',
    );
    expect(screen.getByRole('radio', { name: 'Criar uma cópia' })).toBeChecked();
  });

  it('a conversation that was not changed moments ago shows no warning', async () => {
    const { user } = renderHistory([conversation()]);
    await user.click(await listed('Supplier form'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a conversation already in the panel is only opened, never imported again', async () => {
    const { adoptConversation, user } = renderHistory([conversation({ adoptedSessionId: 's4' })]);
    await user.click(await listed('Supplier form'));
    expect(screen.getByText('Já está no painel')).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Continuar esta conversa' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Abrir no painel' }));
    expect(await screen.findByText('session page of the test router')).toBeInTheDocument();
    expect(adoptConversation).not.toHaveBeenCalled();
  });

  it('says that it is importing while the service works, and asks only once', async () => {
    const adoptConversation = vi
      .fn<ApiClient['adoptConversation']>()
      .mockReturnValue(new Promise(() => undefined));
    const { user } = renderHistory([conversation()], { adoptConversation });
    await user.click(await listed('Supplier form'));
    const open = screen.getByRole('button', { name: 'Abrir no painel' });
    fireEvent.click(open);
    fireEvent.click(open);
    expect(await screen.findByText('Importando o histórico…')).toBeInTheDocument();
    expect(adoptConversation).toHaveBeenCalledTimes(1);
    expect(open).toBeDisabled();
  });

  it('an import that fails says why and can be tried again', async () => {
    const adoptConversation = vi
      .fn<ApiClient['adoptConversation']>()
      .mockRejectedValueOnce(new ApiError(409, 'conflict', 'The conversation is open elsewhere.'))
      .mockResolvedValue({ sessionId: 's9' });
    const { user } = renderHistory([conversation()], { adoptConversation });
    await user.click(await listed('Supplier form'));
    await user.click(screen.getByRole('button', { name: 'Abrir no painel' }));
    expect(await screen.findByText('Não deu para abrir a conversa.')).toBeInTheDocument();
    expect(screen.getByText('The conversation is open elsewhere.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Abrir no painel' }));
    await waitFor(() => {
      expect(adoptConversation).toHaveBeenCalledTimes(2);
    });
  });

  it('a project without conversations says so', async () => {
    renderHistory([]);
    expect(await screen.findByText('Este projeto ainda não tem conversa')).toBeInTheDocument();
    expect(screen.queryByRole('searchbox', { name: 'Buscar conversa' })).toBeNull();
  });

  it('a list that fails to load can be asked again', async () => {
    const conversations = vi
      .fn<ApiClient['conversations']>()
      .mockRejectedValueOnce(new ApiError(500, 'internal', 'The folder could not be read.'))
      .mockResolvedValue([conversation()]);
    const { user } = renderHistory([], { conversations });
    expect(await screen.findByText('Não deu para listar as conversas.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await listed('Supplier form')).toBeInTheDocument();
  });
});
