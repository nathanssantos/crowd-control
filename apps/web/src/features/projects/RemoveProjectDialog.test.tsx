import { emptyWorkspace } from '@crowd-control/core';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { envelopes, shopStarted } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { RemoveProjectDialog } from './RemoveProjectDialog.tsx';

function renderRemoval(removeProject: ApiClient['removeProject']) {
  const store = createPanelStore();
  store.getState().seedWorkspace(emptyWorkspace());
  for (const event of envelopes(shopStarted)) store.getState().applyEvent(event);
  const onClose = vi.fn<() => void>();
  renderWithPanel(<RemoveProjectDialog projectId="p1" onClose={onClose} />, {
    store,
    client: fakeClient({ removeProject }),
  });
  return { onClose, user: userEvent.setup() };
}

describe('removing a project from the panel', () => {
  it('says that the conversations stay on disk and that only the panel loses the project', () => {
    renderRemoval(vi.fn<ApiClient['removeProject']>());
    expect(screen.getByRole('dialog', { name: 'Remover projeto' })).toHaveAccessibleDescription(
      'O projeto "Shop" sai do painel. As conversas continuam no disco, e nada é apagado da pasta.',
    );
  });

  it('confirming removes that project and closes the dialog', async () => {
    const removeProject = vi.fn<ApiClient['removeProject']>().mockResolvedValue(undefined);
    const { onClose, user } = renderRemoval(removeProject);
    await user.click(screen.getByRole('button', { name: 'Remover do painel' }));
    expect(removeProject).toHaveBeenCalledWith('p1');
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('cancelling removes nothing', async () => {
    const removeProject = vi.fn<ApiClient['removeProject']>();
    const { onClose, user } = renderRemoval(removeProject);
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(removeProject).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('two clicks before the screen updates remove once', async () => {
    const removeProject = vi
      .fn<ApiClient['removeProject']>()
      .mockReturnValue(new Promise(() => undefined));
    renderRemoval(removeProject);
    const confirm = screen.getByRole('button', { name: 'Remover do painel' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => {
      expect(removeProject).toHaveBeenCalledTimes(1);
    });
  });

  it('a removal that fails keeps the dialog open with the reason', async () => {
    const removeProject = vi
      .fn<ApiClient['removeProject']>()
      .mockRejectedValue(new ApiError(409, 'conflict', 'A session of the project is working.'));
    const { onClose, user } = renderRemoval(removeProject);
    await user.click(screen.getByRole('button', { name: 'Remover do painel' }));
    expect(await screen.findByText('Não deu para remover o projeto.')).toBeInTheDocument();
    expect(screen.getByText('A session of the project is working.')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('a project that is already gone shows no dialog', () => {
    renderWithPanel(
      <RemoveProjectDialog projectId="never-existed" onClose={vi.fn<() => void>()} />,
      { client: fakeClient() },
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
