import type { BoardRules, Review, WorkItemDetail } from '@crowd-control/protocol';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { envelopes, FIXTURE_TIME, shopStarted } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { shellActionsOfTheTest } from '../../testing/shellActions.ts';
import { ShellActionsContext } from '../shell/shellActions.ts';
import { WorkItemPage } from './WorkItemPage.tsx';

const RULES: BoardRules = {
  columns: [
    { name: 'todo', closed: null },
    { name: 'doing', closed: null },
  ],
  mover: 'move',
  claimPath: [],
  blockedBy: null,
};

const REVIEW: Review = {
  repository: 'shop',
  number: 12,
  title: 'feat: supplier form',
  branch: 'feat/supplier-form',
  url: 'https://example.test/pull/12',
  draft: true,
  pipeline: 'success',
  role: 'mine',
};

function detail(
  overrides: Partial<WorkItemDetail> = {},
  card: Partial<WorkItemDetail['card']> = {},
): WorkItemDetail {
  return {
    card: {
      key: 'SHOP-3',
      title: 'Supplier screen',
      status: 'todo',
      url: 'https://example.test/t/SHOP-3',
      owner: 'someone',
      type: 'Story',
      description: 'First line\n<b>not bold</b>',
      parent: { key: 'SHOP-1', title: 'Registry', status: 'doing', url: null },
      children: [{ key: 'SHOP-4', title: '[FRONT]', status: 'todo', url: null }],
      ...card,
    },
    readAt: FIXTURE_TIME,
    fromTheBoard: true,
    problem: null,
    reviews: [REVIEW],
    deliveries: [
      {
        review: '12',
        stage: 'review_draft',
        branch: 'feat/supplier-form',
        hoursCard: null,
        hours: [{ at: FIXTURE_TIME, hours: 1.5, description: 'Form layout' }],
      },
    ],
    deliverables: [
      {
        sessionId: 's1',
        id: 'd1',
        kind: 'page',
        title: 'The report',
        url: 'https://example.test/report',
        path: null,
        note: 'Both read it.',
        at: FIXTURE_TIME,
      },
    ],
    ...overrides,
  };
}

function renderItem(overrides: Partial<ApiClient> = {}, path = '/projects/p1/work/SHOP-3') {
  const store = createPanelStore();
  for (const event of envelopes([
    ...shopStarted,
    {
      type: 'request.created',
      payload: {
        request: {
          id: 'r1',
          projectId: 'p1',
          sessionId: 's1',
          text: 'Finish SHOP-3 today',
          attachments: [],
          createdAt: FIXTURE_TIME,
        },
      },
    },
    {
      type: 'request.created',
      payload: {
        request: {
          id: 'r2',
          projectId: 'p1',
          sessionId: 's-gone',
          text: 'SHOP-3 in a session that is not here',
          attachments: [],
          createdAt: FIXTURE_TIME,
        },
      },
    },
  ])) {
    store.getState().applyEvent(event);
  }
  const actions = shellActionsOfTheTest();
  const client = fakeClient({
    workItem: () => Promise.resolve(detail()),
    workItemHours: () =>
      Promise.resolve({
        available: true,
        card: 'SHOP-3',
        totalHours: 2.25,
        entries: [
          { id: '1', at: '2026-11-24T09:00', hours: 1.5, description: 'Form layout' },
          { id: '2', at: null, hours: 0.75, description: 'Validation' },
        ],
        canDelete: true,
      }),
    boardRules: () => Promise.resolve({ available: true, rules: RULES }),
    workActions: () => Promise.resolve({ declared: false, actions: [], problems: [] }),
    ...overrides,
  });
  renderWithPanel(
    <ShellActionsContext value={actions}>
      <WorkItemPage />
    </ShellActionsContext>,
    { client, store, path, routePattern: '/projects/:projectId/work/:key' },
  );
  return { actions, user: userEvent.setup() };
}

function region(name: string): HTMLElement {
  return screen.getByRole('region', { name });
}

describe('the page of a card', () => {
  it('shows the card, its way back, its address and where it stands', async () => {
    renderItem();
    expect(await screen.findByRole('heading', { level: 1, name: 'Supplier screen' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Todas as tarefas' })).toHaveAttribute('href', '/work');
    expect(screen.getByRole('link', { name: 'Abrir no board' })).toHaveAttribute(
      'href',
      'https://example.test/t/SHOP-3',
    );
    expect(screen.getByText('com someone')).toBeVisible();
    expect(screen.getByText(/^lido no board /)).toBeVisible();
    expect(document.title).toContain('SHOP-3 · Supplier screen');
  });

  it('the description is drawn as plain text, never as html', async () => {
    renderItem();
    const text = await screen.findByText(/First line/);
    expect(text).toHaveTextContent('<b>not bold</b>');
    expect(text.querySelector('b')).toBeNull();
  });

  it('the parent and the children lead to their own pages', async () => {
    renderItem();
    await screen.findByRole('heading', { level: 1 });
    const family = region('Pai e filhos');
    expect(within(family).getByRole('link', { name: 'SHOP-1' })).toHaveAttribute(
      'href',
      '/projects/p1/work/SHOP-1',
    );
    expect(within(family).getByRole('link', { name: 'SHOP-4' })).toHaveAttribute(
      'href',
      '/projects/p1/work/SHOP-4',
    );
  });

  it('the branch and the review come from the collection and from the registry', async () => {
    renderItem();
    await screen.findByRole('heading', { level: 1 });
    const code = region('Branch e revisão');
    expect(within(code).getByRole('link', { name: 'feat: supplier form' })).toHaveAttribute(
      'href',
      'https://example.test/pull/12',
    );
    expect(code).toHaveTextContent('Entrega registrada na revisão #12');
    expect(code).toHaveTextContent('Rascunho');
  });

  it('the sessions are the ones whose requests cite the card, with the state they have now', async () => {
    renderItem();
    await screen.findByRole('heading', { level: 1 });
    const sessions = within(region('Sessões que citam este card')).getAllByRole('listitem');
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toHaveTextContent('Finish SHOP-3 today');
    expect(sessions[0]).toHaveTextContent('1 pedido');
    expect(sessions[0]).toHaveTextContent('Pronta');
    expect(within(sessions[0]!).getByRole('link', { name: 'Agente do projeto' })).toHaveAttribute(
      'href',
      '/sessions/s1',
    );
  });

  it('the hours show each entry and the total', async () => {
    renderItem();
    expect(await screen.findByText('2,25 h no total')).toBeVisible();
    const entries = within(region('Horas lançadas')).getAllByRole('listitem');
    expect(entries.map((entry) => entry.textContent)).toEqual([
      expect.stringMatching(/^1,5 hForm layout.+Apagar$/),
      '0,75 hValidationApagar',
    ]);
  });

  it('the deliverables of its sessions open from here', async () => {
    renderItem();
    await screen.findByRole('heading', { level: 1 });
    const made = region('Entregáveis');
    expect(made).toHaveTextContent('Both read it.');
    expect(within(made).getByRole('link', { name: /The report/ })).toHaveAttribute(
      'href',
      'https://example.test/report',
    );
  });

  it('a card with nothing around it says so in each part', async () => {
    renderItem({
      workItem: () =>
        Promise.resolve(
          detail(
            { reviews: [], deliveries: [], deliverables: [] },
            {
              key: 'SHOP-77',
              url: null,
              owner: null,
              type: null,
              description: null,
              parent: null,
              children: [],
            },
          ),
        ),
      workItemHours: () =>
        Promise.resolve({
          available: true,
          card: 'SHOP-77',
          entries: [],
          totalHours: 0,
          canDelete: true,
        }),
    });
    for (const text of [
      'O card não tem descrição.',
      'Este card não tem pai nem filhos.',
      'Nenhuma revisão liga a este card.',
      'Nenhum pedido citou este card ainda.',
      'Nenhuma sessão deste card entregou algo ainda.',
      'Nenhuma hora lançada.',
    ]) {
      expect(await screen.findByText(text)).toBeVisible();
    }
    expect(screen.queryByRole('link', { name: 'Abrir no board' })).toBeNull();
  });

  it('a board out of reach says so, with the reason, and shows the last collection', async () => {
    renderItem({
      workItem: () => Promise.resolve(detail({ fromTheBoard: false, problem: 'HTTP 503' })),
    });
    expect(await screen.findByText('HTTP 503')).toBeVisible();
    expect(screen.getByText(/O board não respondeu agora/)).toBeVisible();
    expect(screen.queryByText(/^lido no board/)).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Supplier screen' })).toBeVisible();
  });

  it('a tracker the project does not read shows the hours of the registry instead', async () => {
    renderItem({
      workItemHours: () =>
        Promise.resolve({
          available: false,
          card: null,
          entries: [],
          totalHours: 0,
          canDelete: false,
        }),
    });
    expect(
      await screen.findByText('Este projeto não lê horas lançadas para este card.'),
    ).toBeVisible();
    expect(
      within(screen.getByRole('list', { name: 'No registro de entregas' })).getByText(
        'Form layout',
      ),
    ).toBeVisible();
  });

  it('hours are logged from the card in a form', async () => {
    const { user } = renderItem({
      hoursCards: () =>
        Promise.resolve({
          available: true,
          suggested: 'SHOP-3',
          cards: [{ id: 'SHOP-3', name: 'SHOP-3 - Supplier screen', status: null, url: null }],
          workedMinutes: 0,
          workedSince: null,
          problem: null,
        }),
    });
    await user.click(await screen.findByRole('button', { name: 'Lançar horas' }));
    expect(await screen.findByRole('dialog', { name: 'Lançar horas em SHOP-3' })).toBeVisible();
  });

  it('a tracker the project does not read offers no form to log hours', async () => {
    renderItem({
      workItemHours: () =>
        Promise.resolve({
          available: false,
          card: null,
          entries: [],
          totalHours: 0,
          canDelete: false,
        }),
    });
    await screen.findByText('Este projeto não lê horas lançadas para este card.');
    expect(screen.queryByRole('button', { name: 'Lançar horas' })).toBeNull();
  });

  it('hours that could not be read say why and can be tried again, and the card stays', async () => {
    const workItemHours = vi
      .fn<ApiClient['workItemHours']>()
      .mockRejectedValueOnce(new ApiError(502, 'failed', 'The tracker refused.'))
      .mockResolvedValue({
        available: true,
        card: 'SHOP-3',
        entries: [],
        totalHours: 0,
        canDelete: true,
      });
    const { user } = renderItem({ workItemHours });
    expect(await screen.findByText('The tracker refused.')).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: 'Supplier screen' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Nenhuma hora lançada.')).toBeVisible();
  });

  it('a card nobody knows says so, and another failure can be tried again', async () => {
    renderItem({ workItem: () => Promise.reject(new ApiError(404, 'not_found', 'card')) });
    expect(await screen.findByText(/a última coleta não o tem/)).toBeVisible();
  });

  it('a service that fails says why and can be tried again', async () => {
    const workItem = vi
      .fn<ApiClient['workItem']>()
      .mockRejectedValueOnce(new ApiError(502, 'failed', 'The skill timed out.'))
      .mockResolvedValue(detail());
    const { user } = renderItem({ workItem });
    expect(await screen.findByText('The skill timed out.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Supplier screen');
  });

  it('a project the panel does not know says so', () => {
    renderItem({}, '/projects/nope/work/SHOP-3');
    expect(screen.queryByRole('heading', { level: 1, name: 'Supplier screen' })).toBeNull();
  });

  it('an address that is not a web address never becomes a link', async () => {
    renderItem({ workItem: () => Promise.resolve(detail({}, { url: 'javascript:alert(1)' })) });
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('link', { name: 'Abrir no board' })).toBeNull();
  });
});

describe('acting on a card from its page', () => {
  it('an action opens a request already written, and sends nothing', async () => {
    const { actions, user } = renderItem({
      workActions: () =>
        Promise.resolve({
          declared: true,
          problems: [],
          actions: [
            { label: 'Implementar', icon: 'build', request: '/implement {key}', to: 'new_session' },
          ],
        }),
    });
    await user.click(await screen.findByRole('button', { name: 'Implementar' }));
    expect(actions.openRequestDialog).toHaveBeenCalledWith({
      projectId: 'p1',
      text: '/implement SHOP-3',
      inNewSession: true,
    });
  });

  it('moving asks first, then reads the card again and says where it is', async () => {
    let status = 'todo';
    const moveCard = vi.fn<ApiClient['moveCard']>().mockImplementation((_project, _key, { to }) => {
      status = to;
      return Promise.resolve({ state: 'moved', status: to, steps: [] });
    });
    const { user } = renderItem({
      workItem: () => Promise.resolve(detail({}, { status })),
      checkCardMove: () =>
        Promise.resolve({
          state: 'allowed',
          status: 'todo',
          nextStep: null,
          checkedByTheSkill: true,
          assignsToMe: false,
        }),
      moveCard,
    });
    const open = await screen.findByRole('button', { name: 'Mover para…' });
    await waitFor(() => {
      expect(open).toBeEnabled();
    });
    await user.click(open);
    const dialog = await screen.findByRole('dialog', { name: 'Mover SHOP-3' });
    const confirm = await within(dialog).findByRole('button', { name: 'Mover para doing' });
    await waitFor(() => {
      expect(confirm).toBeEnabled();
    });
    await user.click(confirm);
    expect(await screen.findByText('SHOP-3 está em "doing" no board.')).toBeVisible();
    expect(moveCard).toHaveBeenCalledTimes(1);
  });

  it('a card with nowhere to go cannot be moved, and the board says what it allows', async () => {
    renderItem({
      boardRules: () =>
        Promise.resolve({
          available: true,
          rules: { ...RULES, mover: 'none', blockedBy: 'no_write_secret' },
        }),
    });
    expect(
      await screen.findByText('Falta, nesta máquina, a chave de escrita do board.'),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Mover para…' })).toBeDisabled();
  });

  it('reading again asks the board once more', async () => {
    const workItem = vi.fn<ApiClient['workItem']>().mockResolvedValue(detail());
    const { user } = renderItem({ workItem });
    await user.click(await screen.findByRole('button', { name: 'Ler de novo' }));
    await waitFor(() => {
      expect(workItem).toHaveBeenCalledTimes(2);
    });
  });
});

describe('deleting an entry from the hours of a card', () => {
  const FORM_LAYOUT = { id: '1', at: '2026-11-24T09:00', hours: 1.5, description: 'Form layout' };
  const VALIDATION = { id: '2', at: null, hours: 0.75, description: 'Validation' };
  const DELETE_FORM_LAYOUT = 'Apagar o lançamento de 24 de nov., 09:00 (1,5 h)';

  function hoursWith(entries: (typeof FORM_LAYOUT | typeof VALIDATION)[], canDelete = true) {
    return {
      available: true,
      card: 'SHOP-3',
      totalHours: entries.reduce((total, entry) => total + entry.hours, 0),
      entries,
      canDelete,
    };
  }

  function renderDeletion(overrides: Partial<ApiClient> = {}) {
    const workItemHours = vi
      .fn<ApiClient['workItemHours']>()
      .mockResolvedValueOnce(hoursWith([FORM_LAYOUT, VALIDATION]))
      .mockResolvedValue(hoursWith([VALIDATION]));
    const previewHoursDeletion = vi.fn<ApiClient['previewHoursDeletion']>(() =>
      Promise.resolve({ previewId: 'deletion-1', hoursCard: 'SHOP-3', entry: FORM_LAYOUT }),
    );
    const deleteHoursEntry = vi.fn<ApiClient['deleteHoursEntry']>(() =>
      Promise.resolve({ deleted: true, entry: FORM_LAYOUT }),
    );
    const rendered = renderItem({
      workItemHours,
      previewHoursDeletion,
      deleteHoursEntry,
      ...overrides,
    });
    return { ...rendered, workItemHours, previewHoursDeletion, deleteHoursEntry };
  }

  async function openTheConfirmation(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole('button', { name: DELETE_FORM_LAYOUT }));
    return screen.findByRole('dialog', { name: 'Apagar o lançamento' });
  }

  it('each entry offers a quiet delete named after its time and hours', async () => {
    renderDeletion();
    const entries = within(await screen.findByRole('list', { name: 'Horas lançadas' }));
    expect(entries.getByRole('button', { name: DELETE_FORM_LAYOUT })).toHaveTextContent('Apagar');
    expect(entries.getByRole('button', { name: 'Apagar o lançamento de 0,75 h' })).toBeVisible();
  });

  it('a skill that cannot delete yet gets no delete button', async () => {
    renderItem({
      workItemHours: () => Promise.resolve(hoursWith([FORM_LAYOUT, VALIDATION], false)),
    });
    await screen.findByText('2,25 h no total');
    expect(screen.queryByRole('button', { name: /^Apagar/ })).toBeNull();
  });

  it('an entry without an id gets no delete button', async () => {
    renderItem({
      workItemHours: () =>
        Promise.resolve(hoursWith([{ ...FORM_LAYOUT, id: null } as unknown as typeof FORM_LAYOUT])),
    });
    await screen.findByText('1,5 h no total');
    expect(screen.queryByRole('button', { name: /^Apagar/ })).toBeNull();
  });

  it('the dry run comes first, and the confirmation names the entry with the focus on Cancelar', async () => {
    const { user, previewHoursDeletion, deleteHoursEntry } = renderDeletion();
    const dialog = await openTheConfirmation(user);
    expect(previewHoursDeletion).toHaveBeenCalledWith('p1', 'SHOP-3', '1', { hoursCard: 'SHOP-3' });
    expect(dialog).toHaveTextContent('24 de nov., 09:00 · 1,5 h');
    expect(dialog).toHaveTextContent('Form layout');
    expect(dialog).toHaveTextContent('não volta');
    expect(dialog).toHaveTextContent('fica registrada no card');
    expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toHaveFocus();
    expect(deleteHoursEntry).not.toHaveBeenCalled();
  });

  it('cancelling deletes nothing and gives the focus back to the entry', async () => {
    const { user, deleteHoursEntry } = renderDeletion();
    const dialog = await openTheConfirmation(user);
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Apagar o lançamento' })).toBeNull();
    });
    expect(screen.getByRole('button', { name: DELETE_FORM_LAYOUT })).toHaveFocus();
    expect(deleteHoursEntry).not.toHaveBeenCalled();
  });

  it('confirming deletes with the id of the dry run and reads the hours again', async () => {
    const { user, deleteHoursEntry, workItemHours } = renderDeletion();
    const dialog = await openTheConfirmation(user);
    await user.click(within(dialog).getByRole('button', { name: 'Apagar' }));
    expect(deleteHoursEntry).toHaveBeenCalledWith('p1', 'SHOP-3', '1', { previewId: 'deletion-1' });
    expect(await screen.findByText('0,75 h no total')).toBeVisible();
    expect(workItemHours).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: DELETE_FORM_LAYOUT })).toBeNull();
    expect(screen.getByRole('button', { name: 'Lançar horas' })).toHaveFocus();
  });

  it('the second click of a double click on the confirmation does not delete', async () => {
    const { user, deleteHoursEntry } = renderDeletion();
    const dialog = await openTheConfirmation(user);
    const confirm = within(dialog).getByRole('button', { name: 'Apagar' });
    fireEvent.click(confirm, { detail: 2 });
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(deleteHoursEntry).not.toHaveBeenCalled();
  });

  it('two clicks on the confirmation before the screen redraws delete once', async () => {
    let release: () => void = () => undefined;
    const deleteHoursEntry = vi.fn<ApiClient['deleteHoursEntry']>(
      () =>
        new Promise((resolve) => {
          release = () => {
            resolve({ deleted: true, entry: FORM_LAYOUT });
          };
        }),
    );
    const { user } = renderDeletion({ deleteHoursEntry });
    const dialog = await openTheConfirmation(user);
    const confirm = within(dialog).getByRole('button', { name: 'Apagar' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => {
      expect(deleteHoursEntry).toHaveBeenCalled();
    });
    release();
    expect(await screen.findByText('0,75 h no total')).toBeVisible();
    expect(deleteHoursEntry).toHaveBeenCalledTimes(1);
  });

  it('a dry run the skill refuses shows its reason in the row, and nothing opens', async () => {
    const { user } = renderDeletion({
      previewHoursDeletion: () =>
        Promise.reject(
          new ApiError(400, 'refused', 'a skill de horas deste projeto ainda não sabe apagar'),
        ),
    });
    await user.click(await screen.findByRole('button', { name: DELETE_FORM_LAYOUT }));
    const row = screen.getByRole('button', { name: DELETE_FORM_LAYOUT }).closest('li');
    expect(
      await within(row as HTMLElement).findByText(
        'a skill de horas deste projeto ainda não sabe apagar',
      ),
    ).toBeVisible();
    expect(screen.queryByRole('dialog', { name: 'Apagar o lançamento' })).toBeNull();
  });

  it('a deletion the skill refuses shows its reason in the row and keeps the entry', async () => {
    const { user } = renderDeletion({
      deleteHoursEntry: () =>
        Promise.reject(
          new ApiError(
            400,
            'refused',
            'o lançamento 1 não está entre os seus lançamentos do card SHOP-3: nada foi apagado',
          ),
        ),
    });
    const dialog = await openTheConfirmation(user);
    await user.click(within(dialog).getByRole('button', { name: 'Apagar' }));
    const row = screen.getByRole('button', { name: DELETE_FORM_LAYOUT }).closest('li');
    expect(await within(row as HTMLElement).findByRole('alert')).toHaveTextContent(
      'o lançamento 1 não está entre os seus lançamentos do card SHOP-3: nada foi apagado',
    );
    expect(screen.getByText('2,25 h no total')).toBeVisible();
  });

  it('an entry the skill still finds after deleting asks to check the tracker', async () => {
    const { user } = renderDeletion({
      deleteHoursEntry: () => Promise.resolve({ deleted: false, entry: FORM_LAYOUT }),
    });
    const dialog = await openTheConfirmation(user);
    await user.click(within(dialog).getByRole('button', { name: 'Apagar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'o lançamento continua no card. Confira no controle de horas',
    );
    expect(screen.getByRole('button', { name: DELETE_FORM_LAYOUT })).toHaveFocus();
  });
});
