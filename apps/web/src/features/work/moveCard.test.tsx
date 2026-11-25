import type { BoardRules, MoveOutcome, WorkSnapshot } from '@crowd-control/protocol';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { envelopes, FIXTURE_TIME, shopStarted } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { shellActionsOfTheTest } from '../../testing/shellActions.ts';
import { ShellActionsContext } from '../shell/shellActions.ts';
import { MoveCardDialog } from './MoveCardDialog.tsx';
import { WorkPage } from './WorkPage.tsx';

const RULES: BoardRules = {
  columns: [
    { name: 'backlog', closed: null },
    { name: 'ready to start', closed: null },
    { name: 'development', closed: null },
    { name: 'done', closed: 'final_status' },
    { name: 'archive', closed: 'past_the_last_of_ours' },
  ],
  mover: 'move',
  claimPath: ['ready to start', 'development'],
  blockedBy: null,
};

const ALLOWED = {
  state: 'allowed',
  status: 'ready to start',
  nextStep: 'ready to start -> development',
  checkedByTheSkill: true,
  assignsToMe: false,
} as const;

function snapshot(status = 'ready to start'): WorkSnapshot {
  return {
    collectedAt: FIXTURE_TIME,
    board: { name: 'Shop board', columns: RULES.columns.map((column) => column.name) },
    items: [
      {
        key: 'SHOP-3',
        title: 'Supplier screen',
        status,
        url: null,
        parentKey: null,
        hasDescription: true,
        updatedOn: null,
        queue: 'in_flight',
        pendingSubtasks: 0,
      },
    ],
    reviews: [],
    sources: { tasks: { state: 'ok' }, code: { state: 'ok' } },
  };
}

function renderWork(overrides: Partial<ApiClient> = {}) {
  const store = createPanelStore();
  for (const event of envelopes(shopStarted)) store.getState().applyEvent(event);
  let status = 'ready to start';
  const moveCard = vi.fn<ApiClient['moveCard']>().mockImplementation((_project, _key, { to }) => {
    status = to;
    return Promise.resolve({ state: 'moved', status: to, steps: [] });
  });
  const checkCardMove = vi.fn<ApiClient['checkCardMove']>().mockResolvedValue(ALLOWED);
  const client = fakeClient({
    work: () => Promise.resolve({ available: true, snapshot: snapshot(status) }),
    boardRules: () => Promise.resolve({ available: true, rules: RULES }),
    workActions: () => Promise.resolve({ declared: false, actions: [], problems: [] }),
    deliveries: () => Promise.resolve({ available: false, snapshot: null }),
    moveCard,
    checkCardMove,
    ...overrides,
  });
  renderWithPanel(
    <ShellActionsContext value={shellActionsOfTheTest()}>
      <WorkPage />
    </ShellActionsContext>,
    { client, store, path: '/work' },
  );
  return { user: userEvent.setup(), moveCard, checkCardMove };
}

type User = ReturnType<typeof userEvent.setup>;

async function openMove(user: User): Promise<HTMLElement> {
  await user.click(await screen.findByRole('button', { name: 'Opções de SHOP-3' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Mover para…' }));
  return screen.findByRole('dialog', { name: 'Mover SHOP-3' });
}

async function chooseDevelopment(user: User): Promise<HTMLElement> {
  const dialog = await openMove(user);
  await user.click(within(dialog).getByRole('radio', { name: 'development' }));
  return dialog;
}

afterEach(() => {
  window.localStorage.clear();
});

describe('where the panel offers to move a card', () => {
  it('only the columns the rules of the board leave open, and not the one it is in', async () => {
    const { user } = renderWork();
    const dialog = await openMove(user);
    expect(
      within(dialog)
        .getAllByRole('radio')
        .map((option) => option.getAttribute('value')),
    ).toEqual(['backlog', 'development']);
  });

  it('a closed column says why on the board', async () => {
    renderWork();
    expect(await screen.findByText('Estado final: o painel não move para cá.')).toBeVisible();
    expect(screen.getByText('Depois do último estado que é nosso.')).toBeVisible();
  });

  it.each([
    ['provider_cannot_move', 'A skill deste projeto ainda não sabe mover card neste board.'],
    ['no_write_secret', 'Falta, nesta máquina, a chave de escrita do board.'],
    ['board_not_configured', 'O projeto não declara um board.'],
  ] as const)('a board nobody can write (%s) says why, and offers nothing', async (why, text) => {
    const { user } = renderWork({
      boardRules: () =>
        Promise.resolve({ available: true, rules: { ...RULES, mover: 'none', blockedBy: why } }),
    });
    expect(await screen.findByText(text)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Opções de SHOP-3' }));
    expect(screen.queryByRole('menuitem', { name: 'Mover para…' })).toBeNull();
    expect(screen.getByText('Deste estado a skill não move o card.')).toBeVisible();
    expect(screen.queryByText('Estado final: o painel não move para cá.')).toBeNull();
  });

  it('rules that could not be read turn moving off, and the cards stay', async () => {
    renderWork({
      boardRules: () => Promise.reject(new ApiError(502, 'failed', 'The skill timed out.')),
    });
    expect(await screen.findByText('The skill timed out.')).toBeVisible();
    expect(screen.getByText('Supplier screen')).toBeVisible();
  });

  it('a board that only claims says so, and the confirmation says it also assigns', async () => {
    const { user } = renderWork({
      boardRules: () => Promise.resolve({ available: true, rules: { ...RULES, mover: 'claim' } }),
      checkCardMove: () =>
        Promise.resolve({ ...ALLOWED, checkedByTheSkill: false, assignsToMe: true }),
    });
    expect(
      await screen.findByText(
        'Neste board a skill sabe só assumir um card: de ready to start para development.',
      ),
    ).toBeVisible();
    const dialog = await openMove(user);
    expect(within(dialog).getByRole('radio', { name: 'development' })).toBeChecked();
    expect(
      within(dialog).getByText(
        'A skill também põe o card no seu nome, se ele estiver sem responsável.',
      ),
    ).toBeVisible();
    expect(
      await within(dialog).findByText('A skill confere o passo na hora de mover.'),
    ).toBeVisible();
  });
});

describe('moving a card', () => {
  it('asks for confirmation naming the card, from where and to where, and that it is written now', async () => {
    const { user, moveCard, checkCardMove } = renderWork();
    const dialog = await chooseDevelopment(user);
    expect(
      within(dialog).getByText('SHOP-3 sai de "ready to start" e vai para "development".'),
    ).toBeVisible();
    expect(
      within(dialog).getByText('A mudança é escrita no board na hora. Quem usa o board vê.'),
    ).toBeVisible();
    expect(checkCardMove).toHaveBeenCalledWith('p1', 'SHOP-3', {
      from: 'ready to start',
      to: 'development',
    });
    expect(moveCard).not.toHaveBeenCalled();
  });

  it('after the confirmation, the card shows the status the board has', async () => {
    const { user, moveCard } = renderWork();
    const dialog = await chooseDevelopment(user);
    await user.click(await within(dialog).findByRole('button', { name: 'Mover para development' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(moveCard).toHaveBeenCalledExactlyOnceWith('p1', 'SHOP-3', {
      from: 'ready to start',
      to: 'development',
    });
    expect(
      await within(screen.getByRole('list', { name: 'development' })).findByText('Supplier screen'),
    ).toBeVisible();
    expect(screen.getByText('SHOP-3 está em "development" no board.')).toBeVisible();
  });

  it('the focus follows the card to its new column', async () => {
    const { user } = renderWork();
    const dialog = await chooseDevelopment(user);
    await user.click(await within(dialog).findByRole('button', { name: 'Mover para development' }));
    const development = await screen.findByRole('list', { name: 'development' });
    await within(development).findByText('Supplier screen');
    await waitFor(() => {
      expect(within(development).getByRole('button', { name: 'Opções de SHOP-3' })).toHaveFocus();
    });
  });

  it('nothing is written before the skill checked, nor when the person cancels', async () => {
    const { user, moveCard } = renderWork({
      checkCardMove: () => new Promise(() => undefined),
    });
    const dialog = await chooseDevelopment(user);
    expect(await within(dialog).findByText('Conferindo com a skill…')).toBeVisible();
    expect(within(dialog).getByRole('button', { name: 'Mover para development' })).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(moveCard).not.toHaveBeenCalled();
  });

  it('two clicks before the screen redraws move once', async () => {
    const pending = vi
      .fn<ApiClient['moveCard']>()
      .mockReturnValue(new Promise<MoveOutcome>(() => undefined));
    const { user } = renderWork({ moveCard: pending });
    const dialog = await chooseDevelopment(user);
    const confirm = await within(dialog).findByRole('button', { name: 'Mover para development' });
    await waitFor(() => {
      expect(confirm).toBeEnabled();
    });
    confirm.click();
    confirm.click();
    expect(await within(dialog).findByRole('button', { name: 'Movendo…' })).toBeDisabled();
    expect(pending).toHaveBeenCalledTimes(1);
  });

  it('a step the skill refuses says the reason and cannot be confirmed', async () => {
    const { user } = renderWork({
      checkCardMove: () =>
        Promise.resolve({
          state: 'refused',
          code: 'said_by_the_skill',
          reason: 'para entrar em "development" falta o campo Notas',
          status: 'ready to start',
          needsFields: ['Notas'],
        }),
    });
    const dialog = await chooseDevelopment(user);
    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('A skill recusou.');
    expect(alert).toHaveTextContent('para entrar em "development" falta o campo Notas');
    expect(alert).toHaveTextContent('Campos que faltam no card: Notas.');
    expect(within(dialog).getByRole('button', { name: 'Mover para development' })).toBeDisabled();
    expect(within(dialog).queryByText(/sai de/)).toBeNull();
  });

  it('a card that moved meanwhile says where it is now, and another column can be chosen', async () => {
    const { user, checkCardMove } = renderWork({
      moveCard: () =>
        Promise.resolve({
          state: 'refused',
          code: 'moved_meanwhile',
          reason: null,
          status: 'done',
          needsFields: [],
        }),
    });
    const dialog = await chooseDevelopment(user);
    const confirm = within(dialog).getByRole('button', { name: 'Mover para development' });
    await waitFor(() => {
      expect(confirm).toBeEnabled();
    });
    await user.click(confirm);
    expect(await within(dialog).findByText('No board, este card já está em "done".')).toBeVisible();
    expect(confirm).toBeDisabled();
    await user.click(within(dialog).getByRole('radio', { name: 'backlog' }));
    expect(within(dialog).queryByText(/No board, este card já está/)).toBeNull();
    expect(within(dialog).getByText('SHOP-3 sai de "done" e vai para "backlog".')).toBeVisible();
    expect(checkCardMove).toHaveBeenLastCalledWith('p1', 'SHOP-3', { from: 'done', to: 'backlog' });
  });

  it('a card found elsewhere by the check: closing shows it where the board has it', async () => {
    let status = 'ready to start';
    const { user } = renderWork({
      work: () => Promise.resolve({ available: true, snapshot: snapshot(status) }),
      checkCardMove: () => {
        status = 'backlog';
        return Promise.resolve({
          state: 'refused',
          code: 'moved_meanwhile',
          reason: null,
          status,
          needsFields: [],
        });
      },
    });
    const dialog = await chooseDevelopment(user);
    expect(
      await within(dialog).findByText('No board, este card já está em "backlog".'),
    ).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(
      await within(screen.getByRole('list', { name: 'backlog' })).findByText('Supplier screen'),
    ).toBeVisible();
  });

  it('a walk that stopped half way says where, with the steps it took', async () => {
    const { user } = renderWork({
      moveCard: () =>
        Promise.resolve({
          state: 'stopped',
          status: 'backlog',
          steps: ['ready to start -> backlog'],
          reason: 'sem transição',
          needsFields: ['Notas'],
        }),
    });
    const dialog = await chooseDevelopment(user);
    const confirm = within(dialog).getByRole('button', { name: 'Mover para development' });
    await waitFor(() => {
      expect(confirm).toBeEnabled();
    });
    await user.click(confirm);
    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('O card parou em "backlog", antes do destino.');
    expect(alert).toHaveTextContent('Passos dados: ready to start -> backlog.');
    expect(alert).toHaveTextContent('sem transição');
    expect(alert).toHaveTextContent('Campos que faltam no card: Notas.');
  });

  it('a walk that stopped without an answer from the board says that', async () => {
    const { user } = renderWork({
      moveCard: () =>
        Promise.resolve({
          state: 'stopped',
          status: null,
          steps: [],
          reason: null,
          needsFields: [],
        }),
    });
    const dialog = await chooseDevelopment(user);
    const confirm = within(dialog).getByRole('button', { name: 'Mover para development' });
    await waitFor(() => {
      expect(confirm).toBeEnabled();
    });
    await user.click(confirm);
    expect(
      await within(dialog).findByText(/o board não respondeu em que estado ele está/),
    ).toBeVisible();
  });

  it('a service that fails says so and the dialog stays', async () => {
    const { user } = renderWork({
      moveCard: () => Promise.reject(new ApiError(502, 'failed', 'HTTP 503')),
    });
    const dialog = await chooseDevelopment(user);
    const confirm = within(dialog).getByRole('button', { name: 'Mover para development' });
    await waitFor(() => {
      expect(confirm).toBeEnabled();
    });
    await user.click(confirm);
    expect(await within(dialog).findByText('HTTP 503')).toBeVisible();
  });

  it('a check that fails can be tried again', async () => {
    const checkCardMove = vi
      .fn<ApiClient['checkCardMove']>()
      .mockRejectedValueOnce(new ApiError(502, 'failed', 'HTTP 503'))
      .mockResolvedValue(ALLOWED);
    const { user } = renderWork({ checkCardMove });
    const dialog = await chooseDevelopment(user);
    await user.click(await within(dialog).findByRole('button', { name: 'Tentar de novo' }));
    expect(await within(dialog).findByText('A skill conferiu: este passo existe.')).toBeVisible();
  });
});

describe('a collection that ends while the confirmation is open', () => {
  it('does not change what the person is confirming', async () => {
    const card = { key: 'SHOP-3', title: 'Supplier screen', status: 'ready to start' };
    const client = fakeClient({ checkCardMove: () => Promise.resolve(ALLOWED) });
    const dialogFor = (status: string) => (
      <MoveCardDialog
        projectId="p1"
        card={{ ...card, status }}
        rules={RULES}
        destination="development"
        onClose={vi.fn<() => void>()}
        onMoved={vi.fn<(status: string) => void>()}
      />
    );
    function Screen() {
      const [status, setStatus] = useState(card.status);
      return (
        <>
          <button
            type="button"
            onClick={() => {
              setStatus('backlog');
            }}
          >
            collected again
          </button>
          {dialogFor(status)}
        </>
      );
    }
    renderWithPanel(<Screen />, { client });
    screen.getByText('collected again').click();
    expect(
      await screen.findByText('SHOP-3 sai de "ready to start" e vai para "development".'),
    ).toBeVisible();
    expect(screen.queryByText(/sai de "backlog"/)).toBeNull();
  });
});

describe('a card dropped on a column', () => {
  it('opens the same confirmation, already on that column, with the focus on cancel', async () => {
    const moveCard = vi.fn<ApiClient['moveCard']>();
    renderWithPanel(
      <MoveCardDialog
        projectId="p1"
        card={{ key: 'SHOP-3', title: 'Supplier screen', status: 'ready to start' }}
        rules={RULES}
        destination="development"
        onClose={vi.fn<() => void>()}
        onMoved={vi.fn<(status: string) => void>()}
      />,
      { client: fakeClient({ checkCardMove: () => Promise.resolve(ALLOWED), moveCard }) },
    );
    expect(screen.getByRole('radio', { name: 'development' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveFocus();
    expect(await screen.findByText('A skill conferiu: este passo existe.')).toBeVisible();
    expect(moveCard).not.toHaveBeenCalled();
  });
});
