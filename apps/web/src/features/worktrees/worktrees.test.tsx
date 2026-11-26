import { emptyWorkspace } from '@crowd-control/core';
import type { PruneDecision, Worktree, WorktreesResponse } from '@crowd-control/protocol';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/errors.ts';
import type { FleetClient } from '../../api/fleetClient.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { fakeClient, fakeFleetClient } from '../../testing/fakeClient.ts';
import { envelopes, shopStarted } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { WorktreesPage } from './WorktreesPage.tsx';

function worktree(overrides: Partial<Worktree> = {}): Worktree {
  return {
    path: '/repos/shop-fix',
    main: false,
    branch: 'fix/total',
    head: 'abc',
    locked: false,
    state: 'clean',
    changedFiles: 0,
    lastCommitAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 3).toISOString(),
    createdAt: null,
    sessionIds: [],
    ...overrides,
  };
}

function listing(overrides: Partial<WorktreesResponse> = {}): WorktreesResponse {
  return {
    available: true,
    worktrees: [
      worktree({ path: '/repos/shop', main: true, branch: 'main', sessionIds: ['s1'] }),
      worktree(),
      worktree({ path: '/repos/shop-wip', branch: 'feat/wip', state: 'changed', changedFiles: 3 }),
      worktree({ path: '/repos/shop-gone', branch: null, state: 'missing', locked: true }),
    ],
    canPrune: true,
    ...overrides,
  };
}

function decision(
  path: string,
  action: PruneDecision['action'],
  overrides: Partial<PruneDecision> = {},
): PruneDecision {
  return {
    path,
    branch: path.split('/').at(-1) ?? null,
    head: 'abc',
    action,
    reason: `reason of ${path}`,
    backup: null,
    archive: null,
    ...overrides,
  };
}

const PLAN = [
  decision('/repos/merged', 'remove'),
  decision('/repos/ghost', 'prune'),
  decision('/repos/open', 'keep'),
];

function renderPage(fleet: Partial<FleetClient> = {}, projectId = 'p1') {
  const store = createPanelStore();
  store.getState().seedWorkspace(emptyWorkspace());
  for (const event of envelopes(shopStarted)) store.getState().applyEvent(event);
  renderWithPanel(<WorktreesPage />, {
    store,
    client: fakeClient({
      fleet: fakeFleetClient({ worktrees: () => Promise.resolve(listing()), ...fleet }),
    }),
    path: `/projects/${projectId}/worktrees`,
    routePattern: '/projects/:projectId/worktrees',
  });
  return userEvent.setup();
}

async function rows() {
  return within(await screen.findByRole('list', { name: 'Worktrees do projeto' })).getAllByRole(
    'listitem',
  );
}

describe('the worktrees of a project', () => {
  it('each one says its branch, its state and its age', async () => {
    renderPage();
    const [main, fix, wip, gone] = await rows();
    expect(within(main!).getByText('principal')).toBeInTheDocument();
    expect(within(main!).getByRole('link', { name: 'Shop' })).toHaveAttribute(
      'href',
      '/sessions/s1',
    );
    expect(within(fix!).getByText('fix/total')).toBeInTheDocument();
    expect(within(fix!).getByText('Limpa')).toBeInTheDocument();
    expect(await within(fix!).findByText('último commit há 3 dias')).toBeInTheDocument();
    expect(within(wip!).getByText('3 arquivos sem commit')).toBeInTheDocument();
    expect(within(gone!).getByText('A pasta sumiu')).toBeInTheDocument();
    expect(within(gone!).getByText('travada')).toBeInTheDocument();
  });

  it('a session opens in the chosen one', async () => {
    const openSession = vi.fn<FleetClient['openSession']>().mockResolvedValue({ sessionId: 's9' });
    const user = renderPage({ openSession });
    const [, fix] = await rows();
    await user.click(
      within(fix!).getByRole('button', { name: 'Abrir sessão nesta worktree, fix/total' }),
    );
    expect(openSession).toHaveBeenCalledWith('p1', '/repos/shop-fix');
    expect(await screen.findByText('session page of the test router')).toBeInTheDocument();
  });

  it('a session that could not open says why', async () => {
    const user = renderPage({
      openSession: () => Promise.reject(new ApiError(404, 'not_found', 'gone')),
    });
    const [, fix] = await rows();
    await user.click(within(fix!).getByRole('button'));
    expect(await screen.findByText('Não deu para abrir a sessão.')).toBeInTheDocument();
  });

  it('one whose folder is gone opens no session', async () => {
    renderPage();
    const [, , , gone] = await rows();
    expect(within(gone!).queryByRole('button')).not.toBeInTheDocument();
  });

  it('a folder that is not a repository says so', async () => {
    renderPage({
      worktrees: () => Promise.resolve({ available: false, worktrees: [], canPrune: false }),
    });
    expect(await screen.findByText('Esta pasta não é um repositório git.')).toBeInTheDocument();
  });

  it('a failure offers another try', async () => {
    renderPage({ worktrees: () => Promise.reject(new ApiError(502, 'failed', 'git')) });
    expect(await screen.findByText('Não deu para ler as worktrees.')).toBeInTheDocument();
  });

  it('a project that is not in the panel says so', () => {
    renderPage({}, 'nope');
    expect(screen.getByText('Projeto não encontrado')).toBeInTheDocument();
  });
});

describe('cleaning worktrees', () => {
  async function seePlan(fleet: Partial<FleetClient> = {}) {
    const user = renderPage({
      prunePlan: () => Promise.resolve({ applied: false, decisions: PLAN }),
      ...fleet,
    });
    await user.click(await screen.findByRole('button', { name: 'Ver o que dá para limpar' }));
    return user;
  }

  it('the plan says what goes, what stays and why, and removes nothing', async () => {
    const prune = vi.fn<FleetClient['prune']>();
    await seePlan({ prune });
    expect(await screen.findByText('reason of /repos/merged')).toBeInTheDocument();
    expect(screen.getByText('reason of /repos/open')).toBeInTheDocument();
    expect(prune).not.toHaveBeenCalled();
  });

  it('the confirmation lists exactly what goes, and only then it is removed', async () => {
    const prune = vi.fn<FleetClient['prune']>().mockResolvedValue({
      applied: true,
      decisions: [
        decision('/repos/merged', 'remove', { backup: 'refs/backup/merged-abc' }),
        decision('/repos/ghost', 'prune'),
        decision('/repos/open', 'keep'),
      ],
    });
    const user = await seePlan({ prune });
    await user.click(await screen.findByRole('button', { name: 'Limpar 2 worktrees…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Limpar worktrees' });
    expect(within(dialog).getByText('/repos/merged')).toBeInTheDocument();
    expect(within(dialog).getByText('/repos/ghost')).toBeInTheDocument();
    expect(within(dialog).queryByText('/repos/open')).not.toBeInTheDocument();
    expect(prune).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Limpar' }));
    expect(prune).toHaveBeenCalledWith('p1', ['/repos/merged', '/repos/ghost']);
    expect(await screen.findByText('2 worktrees limpas')).toBeInTheDocument();
    expect(screen.getByText('commit guardado em refs/backup/merged-abc')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('giving up removes nothing', async () => {
    const prune = vi.fn<FleetClient['prune']>();
    const user = await seePlan({ prune });
    await user.click(await screen.findByRole('button', { name: 'Limpar 2 worktrees…' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancelar' }),
    );
    expect(prune).not.toHaveBeenCalled();
  });

  it('a list that changed meanwhile removes nothing and says so in the dialog', async () => {
    const user = await seePlan({
      prune: () => Promise.reject(new ApiError(400, 'refused', 'the list changed')),
    });
    await user.click(await screen.findByRole('button', { name: 'Limpar 2 worktrees…' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Limpar' }));
    expect(await within(dialog).findByText('A limpeza não aconteceu.')).toBeInTheDocument();
    expect(within(dialog).getByText('the list changed')).toBeInTheDocument();
  });

  it('with nothing to clean there is nothing to confirm', async () => {
    await seePlan({
      prunePlan: () =>
        Promise.resolve({ applied: false, decisions: [decision('/repos/open', 'keep')] }),
    });
    expect(await screen.findByText('Nada para limpar agora.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Limpar/ })).not.toBeInTheDocument();
  });

  it('a plan that failed says so', async () => {
    await seePlan({ prunePlan: () => Promise.reject(new ApiError(502, 'failed', 'script')) });
    expect(await screen.findByText('Não deu para conferir o que limpar.')).toBeInTheDocument();
  });

  it('a project without the skill does not offer it', async () => {
    renderPage({ worktrees: () => Promise.resolve(listing({ canPrune: false })) });
    await rows();
    expect(
      screen.queryByRole('button', { name: 'Ver o que dá para limpar' }),
    ).not.toBeInTheDocument();
  });
});
