import type { HoursCardsResponse, HoursPreview } from '@crowd-control/protocol';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/errors.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { HoursDialog } from './HoursDialog.tsx';

const CARDS: HoursCardsResponse = {
  available: true,
  suggested: 'SHOP-3',
  cards: [
    { id: 'SHOP-3', name: 'SHOP-3 - Supplier screen', status: 'desenvolvimento', url: null },
    { id: '86hours7', name: 'SHOP-3 - Review round', status: 'revisão', url: null },
  ],
  workedMinutes: 70,
  workedSince: '2026-11-24T14:45:00.000Z',
  problem: null,
};

const PREVIEW: HoursPreview = {
  previewId: 'preview-1',
  hoursCard: 'SHOP-3',
  hours: 1.25,
  description: 'Built the form',
  start: '2026-11-25T10:00',
  alreadyLogged: [{ id: '1', at: '2026-11-24T09:00', hours: 1.5, description: 'Form layout' }],
  canDelete: true,
};

function renderHours(overrides: Parameters<typeof fakeClient>[0] = {}) {
  const previewHours = vi.fn(() => Promise.resolve(PREVIEW));
  const logHours = vi.fn(() =>
    Promise.resolve({
      logged: true,
      entry: { at: '2026-11-25T10:00', hours: 1.25, description: 'Built the form' },
    }),
  );
  renderWithPanel(
    <HoursDialog projectId="p1" cardKey="SHOP-3" cardTitle="Supplier screen" onClose={vi.fn()} />,
    {
      client: fakeClient({
        hoursCards: () => Promise.resolve(CARDS),
        previewHours,
        logHours,
        ...overrides,
      }),
    },
  );
  return { previewHours, logHours };
}

async function fillAndCheck(user: ReturnType<typeof userEvent.setup>) {
  const dialog = await screen.findByRole('dialog', { name: 'Lançar horas em SHOP-3' });
  await user.click(await within(dialog).findByRole('button', { name: 'Usar 1,25 h' }));
  await user.type(within(dialog).getByLabelText('O que foi feito'), 'Built the form');
  await user.click(within(dialog).getByRole('button', { name: 'Conferir' }));
  return dialog;
}

describe('logging hours from the panel', () => {
  it('suggests the card of the delivery and the time measured since the last entry', async () => {
    renderHours();
    const dialog = await screen.findByRole('dialog', { name: 'Lançar horas em SHOP-3' });
    expect(
      await within(dialog).findByText(
        'Medido nas sessões que citam o card, desde o último lançamento: 1 h 10 min.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('combobox', { name: 'Card de horas' })).toHaveTextContent(
      'SHOP-3 - Supplier screen (o da entrega)',
    );
  });

  it('checking runs the dry run of the skill and posts nothing', async () => {
    const user = userEvent.setup();
    const { previewHours, logHours } = renderHours();
    const dialog = await fillAndCheck(user);
    expect(previewHours).toHaveBeenCalledWith('p1', 'SHOP-3', {
      hoursCard: 'SHOP-3',
      hours: 1.25,
      description: 'Built the form',
      start: null,
    });
    expect(
      await within(dialog).findByText('Lançar 1,25 h no card SHOP-3 - Supplier screen?'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/1,5 h — Form layout/)).toBeInTheDocument();
    expect(logHours).not.toHaveBeenCalled();
  });

  it('the entry goes out only on the confirmation, with what was checked', async () => {
    const user = userEvent.setup();
    const { logHours } = renderHours();
    const dialog = await fillAndCheck(user);
    await user.click(await within(dialog).findByRole('button', { name: 'Lançar 1,25 h' }));
    expect(logHours).toHaveBeenCalledWith('p1', 'SHOP-3', {
      hoursCard: 'SHOP-3',
      hours: 1.25,
      description: 'Built the form',
      start: null,
      previewId: 'preview-1',
    });
    expect(
      await within(dialog).findByText('1,25 h lançadas no card SHOP-3 - Supplier screen.'),
    ).toBeInTheDocument();
  });

  it('the second click of a double click on "Conferir" does not post: the person reads first', async () => {
    const user = userEvent.setup();
    const { logHours } = renderHours();
    const dialog = await fillAndCheck(user);
    const post = await within(dialog).findByRole('button', { name: 'Lançar 1,25 h' });
    fireEvent.click(post, { detail: 2 });
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(logHours).not.toHaveBeenCalled();
    expect(post).toBeEnabled();
    await user.click(post);
    expect(logHours).toHaveBeenCalledTimes(1);
  });

  it('two clicks on the confirmation before the screen redraws post one entry', async () => {
    const user = userEvent.setup();
    let release: () => void = () => undefined;
    const logHours = vi.fn(
      () =>
        new Promise<{ logged: boolean; entry: null }>((resolve) => {
          release = () => {
            resolve({ logged: true, entry: null });
          };
        }),
    );
    renderHours({ logHours });
    const dialog = await fillAndCheck(user);
    const confirm = await within(dialog).findByRole('button', { name: 'Lançar 1,25 h' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => {
      expect(logHours).toHaveBeenCalled();
    });
    release();
    expect(await within(dialog).findByText(/h lançadas no card/)).toBeInTheDocument();
    expect(logHours).toHaveBeenCalledTimes(1);
  });

  it('an entry the skill refuses shows its words and stays in the form', async () => {
    const user = userEvent.setup();
    renderHours({
      previewHours: () =>
        Promise.reject(new ApiError(400, 'refused', '13.0h fora do razoável para um lançamento')),
    });
    const dialog = await fillAndCheck(user);
    expect(
      await within(dialog).findByText('A skill não aceitou o lançamento.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/13.0h fora do razoável/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Conferir' })).toBeInTheDocument();
  });

  it('an entry the skill could not read back asks to check before logging again', async () => {
    const user = userEvent.setup();
    renderHours({ logHours: () => Promise.resolve({ logged: false, entry: null }) });
    const dialog = await fillAndCheck(user);
    await user.click(await within(dialog).findByRole('button', { name: 'Lançar 1,25 h' }));
    expect(await within(dialog).findByText(/não achou o lançamento ao reler/)).toBeInTheDocument();
  });

  it('going back from the confirmation keeps what was typed', async () => {
    const user = userEvent.setup();
    renderHours();
    const dialog = await fillAndCheck(user);
    await user.click(await within(dialog).findByRole('button', { name: 'Voltar e editar' }));
    expect(within(dialog).getByLabelText('O que foi feito')).toHaveValue('Built the form');
    expect(within(dialog).getByLabelText('Horas')).toHaveValue('1,25');
  });

  it('a project without the skill of hours says so and offers nothing to post', async () => {
    renderHours({ hoursCards: () => Promise.resolve({ ...CARDS, available: false, cards: [] }) });
    const dialog = await screen.findByRole('dialog', { name: 'Lançar horas em SHOP-3' });
    expect(
      await within(dialog).findByText('Este projeto não tem a skill de horas.'),
    ).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Conferir' })).toBeNull();
  });
});

describe('deleting from what is already logged on the card', () => {
  const DELETE_FORM_LAYOUT = 'Apagar o lançamento de 24 de nov., 09:00 (1,5 h)';
  const FORM_LAYOUT = PREVIEW.alreadyLogged[0]!;

  function renderWithDeletion(overrides: Parameters<typeof fakeClient>[0] = {}) {
    const previewHours = vi
      .fn<() => Promise<HoursPreview>>()
      .mockResolvedValueOnce(PREVIEW)
      .mockResolvedValue({ ...PREVIEW, previewId: 'preview-2', alreadyLogged: [] });
    const deleteHoursEntry = vi.fn(() => Promise.resolve({ deleted: true, entry: FORM_LAYOUT }));
    const used = renderHours({
      previewHours,
      previewHoursDeletion: () =>
        Promise.resolve({ previewId: 'deletion-1', hoursCard: 'SHOP-3', entry: FORM_LAYOUT }),
      deleteHoursEntry,
      ...overrides,
    });
    return { ...used, previewHours, deleteHoursEntry };
  }

  it('each entry already logged offers a delete, and the confirmation is its own dialog', async () => {
    const user = userEvent.setup();
    renderWithDeletion();
    const dialog = await fillAndCheck(user);
    const logged = within(dialog).getByRole('region', { name: 'Já lançado neste card' });
    await user.click(await within(logged).findByRole('button', { name: DELETE_FORM_LAYOUT }));
    const confirmation = await screen.findByRole('dialog', { name: 'Apagar o lançamento' });
    expect(confirmation).toHaveTextContent('Form layout');
    expect(within(confirmation).getByRole('button', { name: 'Cancelar' })).toHaveFocus();
  });

  it('after deleting, the list is read again from the skill and the entry to log is kept', async () => {
    const user = userEvent.setup();
    const { previewHours, deleteHoursEntry, logHours } = renderWithDeletion();
    const dialog = await fillAndCheck(user);
    await user.click(await within(dialog).findByRole('button', { name: DELETE_FORM_LAYOUT }));
    const confirmation = await screen.findByRole('dialog', { name: 'Apagar o lançamento' });
    await user.click(within(confirmation).getByRole('button', { name: 'Apagar' }));
    expect(deleteHoursEntry).toHaveBeenCalledWith('p1', 'SHOP-3', '1', { previewId: 'deletion-1' });
    expect(await within(dialog).findByText('Nada lançado ainda neste card.')).toBeVisible();
    expect(previewHours).toHaveBeenCalledTimes(2);
    expect(previewHours).toHaveBeenLastCalledWith('p1', 'SHOP-3', {
      hoursCard: 'SHOP-3',
      hours: 1.25,
      description: 'Built the form',
      start: null,
    });
    expect(within(dialog).getByRole('heading', { name: 'Já lançado neste card' })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'Lançar 1,25 h' }));
    expect(logHours).toHaveBeenCalledWith(
      'p1',
      'SHOP-3',
      expect.objectContaining({ previewId: 'preview-2' }),
    );
  });

  it('a skill that cannot delete yet offers no delete in the list', async () => {
    const user = userEvent.setup();
    renderHours({ previewHours: () => Promise.resolve({ ...PREVIEW, canDelete: false }) });
    const dialog = await fillAndCheck(user);
    await within(dialog).findByText(/1,5 h — Form layout/);
    expect(within(dialog).queryByRole('button', { name: /^Apagar/ })).toBeNull();
  });
});
