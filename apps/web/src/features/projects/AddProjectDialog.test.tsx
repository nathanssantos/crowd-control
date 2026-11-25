import type { DirectoryListing } from '@crowd-control/protocol';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { FIXTURE_TIME } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { AddProjectDialog } from './AddProjectDialog.tsx';

const LISTINGS: Partial<Record<string, DirectoryListing>> = {
  '/home/dev': {
    path: '/home/dev',
    parent: '/home',
    entries: [
      { name: 'notes', path: '/home/dev/notes', hasClaudeConfig: false },
      { name: 'shop', path: '/home/dev/shop', hasClaudeConfig: true },
    ],
  },
  '/home/dev/shop': { path: '/home/dev/shop', parent: '/home/dev', entries: [] },
  '/home': {
    path: '/home',
    parent: '/',
    entries: [{ name: 'dev', path: '/home/dev', hasClaudeConfig: false }],
  },
  '/': {
    path: '/',
    parent: null,
    entries: [{ name: 'home', path: '/home', hasClaudeConfig: false }],
  },
};

function renderDialog(overrides: Partial<ApiClient> = {}) {
  const directories = vi.fn<ApiClient['directories']>((path) => {
    const listing = LISTINGS[path ?? '/home/dev'];
    return listing
      ? Promise.resolve(listing)
      : Promise.reject(new ApiError(404, 'not_found', 'No such folder.'));
  });
  const registerProject = vi.fn<ApiClient['registerProject']>((body) =>
    Promise.resolve({
      id: 'p9',
      name: body.name ?? 'shop',
      path: body.path,
      createdAt: FIXTURE_TIME,
    }),
  );
  const onClose = vi.fn<() => void>();
  renderWithPanel(<AddProjectDialog onClose={onClose} />, {
    client: fakeClient({ directories, registerProject, ...overrides }),
  });
  return { directories, registerProject, onClose, user: userEvent.setup() };
}

describe('add project dialog', () => {
  it('starts in the folder the service chooses and lists its sub-folders', async () => {
    const { directories } = renderDialog();
    expect(await screen.findByRole('button', { name: /shop/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'notes' })).toBeInTheDocument();
    expect(directories).toHaveBeenCalledWith(null);
  });

  it('a sub-folder with Claude Code configuration is marked', async () => {
    renderDialog();
    const shop = await screen.findByRole('button', { name: /shop/ });
    expect(within(shop).getByText('Tem configuração do Claude Code')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'notes' })).not.toHaveTextContent(
      'Tem configuração do Claude Code',
    );
  });

  it('opening a sub-folder shows it as the current folder of the breadcrumb', async () => {
    const { user } = renderDialog();
    await user.click(await screen.findByRole('button', { name: /shop/ }));
    const breadcrumb = screen.getByRole('navigation', { name: 'Pasta atual' });
    await waitFor(() => {
      expect(within(breadcrumb).getByRole('button', { name: 'shop' })).toHaveAttribute(
        'aria-current',
        'location',
      );
    });
    expect(screen.getByText('Esta pasta não tem subpastas.')).toBeInTheDocument();
  });

  it('going up one level lists the parent folder', async () => {
    const { user, directories } = renderDialog();
    await user.click(await screen.findByRole('button', { name: 'Subir um nível' }));
    expect(await screen.findByRole('button', { name: 'dev' })).toBeInTheDocument();
    expect(directories).toHaveBeenLastCalledWith('/home');
  });

  it('a folder of the breadcrumb opens that folder', async () => {
    const { user, directories } = renderDialog();
    const breadcrumb = await screen.findByRole('navigation', { name: 'Pasta atual' });
    await user.click(within(breadcrumb).getByRole('button', { name: 'home' }));
    await waitFor(() => {
      expect(directories).toHaveBeenLastCalledWith('/home');
    });
  });

  it('the root has no level above it', async () => {
    const { user } = renderDialog();
    const breadcrumb = await screen.findByRole('navigation', { name: 'Pasta atual' });
    await user.click(within(breadcrumb).getByRole('button', { name: 'Raiz' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Subir um nível' })).toBeDisabled();
    });
  });

  it('adding the folder without a name lets the service name the project', async () => {
    const { user, registerProject, onClose } = renderDialog();
    await user.click(await screen.findByRole('button', { name: /shop/ }));
    await screen.findByText('Esta pasta não tem subpastas.');
    await user.click(screen.getByRole('button', { name: 'Adicionar esta pasta' }));
    expect(registerProject).toHaveBeenCalledWith({ path: '/home/dev/shop' });
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('the name field suggests the name of the folder', async () => {
    renderDialog();
    expect(
      await screen.findByRole('textbox', { name: 'Nome do projeto (opcional)' }),
    ).toHaveAttribute('placeholder', 'dev');
  });

  it('a typed name goes with the folder', async () => {
    const { user, registerProject } = renderDialog();
    await user.type(
      await screen.findByRole('textbox', { name: 'Nome do projeto (opcional)' }),
      '  Shop  ',
    );
    await user.click(screen.getByRole('button', { name: 'Adicionar esta pasta' }));
    expect(registerProject).toHaveBeenCalledWith({ path: '/home/dev', name: 'Shop' });
  });

  it('two clicks before the dialog renders again register the folder once', async () => {
    const { registerProject, onClose } = renderDialog();
    const add = await screen.findByRole('button', { name: 'Adicionar esta pasta' });
    act(() => {
      add.click();
      add.click();
    });
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    expect(registerProject).toHaveBeenCalledTimes(1);
  });

  it('a folder the service refuses shows the error and keeps the dialog open', async () => {
    const registerProject = vi
      .fn<ApiClient['registerProject']>()
      .mockRejectedValue(new ApiError(409, 'conflict', 'This folder is already a project.'));
    const { user, onClose } = renderDialog({ registerProject });
    await user.click(await screen.findByRole('button', { name: 'Adicionar esta pasta' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Não deu para adicionar o projeto.');
    expect(alert).toHaveTextContent('This folder is already a project.');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('a folder that cannot be listed shows the error with a retry', async () => {
    const directories = vi
      .fn<ApiClient['directories']>()
      .mockRejectedValueOnce(new ApiError(500, 'internal', 'Permission denied.'))
      .mockResolvedValue({ path: '/home/dev', parent: '/home', entries: [] });
    const { user } = renderDialog({ directories });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Não deu para listar esta pasta.');
    expect(screen.queryByRole('button', { name: 'Adicionar esta pasta' })).toBeNull();
    await user.click(within(alert).getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('button', { name: 'Adicionar esta pasta' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
