import type { Delivery, DeliveriesResponse } from '@crowd-control/protocol';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { FIXTURE_TIME } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { Deliveries } from './Deliveries.tsx';

const PROJECT = {
  id: 'p1',
  name: 'Shop',
  path: '/repos/shop',
  createdAt: FIXTURE_TIME,
  mainSessionId: null,
};

function delivery(review: string, overrides: Partial<Delivery> = {}): Delivery {
  return {
    review,
    title: `feat: ${review}`,
    url: `https://example.test/pull/${review}`,
    branch: null,
    target: null,
    stage: 'review_draft',
    turnOf: null,
    missing: null,
    actions: [],
    pipeline: null,
    behindBase: null,
    tag: null,
    card: null,
    cardStatus: null,
    cardShouldBe: null,
    hoursLogged: 0,
    problem: null,
    ...overrides,
  };
}

function measured(deliveries: Delivery[], warnings: string[] = []): DeliveriesResponse {
  return { available: true, snapshot: { measuredAt: FIXTURE_TIME, deliveries, warnings } };
}

function renderDeliveries(overrides: Partial<ApiClient>) {
  renderWithPanel(<Deliveries project={PROJECT} now={Date.parse(FIXTURE_TIME) + 60_000} />, {
    client: fakeClient(overrides),
  });
  return userEvent.setup();
}

describe('the deliveries in flight', () => {
  it('a project without the registry shows nothing at all', async () => {
    const deliveries = vi
      .fn<ApiClient['deliveries']>()
      .mockResolvedValue({ available: false, snapshot: null });
    renderDeliveries({ deliveries });
    await waitFor(() => {
      expect(screen.queryByRole('region')).toBeNull();
    });
    expect(deliveries).toHaveBeenCalledWith('p1');
  });

  it('looking measures nothing; it says what measuring does before the person clicks', async () => {
    const measureDeliveries = vi.fn<ApiClient['measureDeliveries']>();
    renderDeliveries({
      deliveries: () => Promise.resolve({ available: true, snapshot: null }),
      measureDeliveries,
    });
    expect(await screen.findByText('Ainda não medi as entregas deste projeto.')).toBeVisible();
    expect(screen.getByText(/git fetch e atualiza o registro local/)).toBeVisible();
    expect(measureDeliveries).not.toHaveBeenCalled();
  });

  it('each one shows its stage, what is missing, whose turn it is, its card and its link', async () => {
    renderDeliveries({
      deliveries: () =>
        Promise.resolve(
          measured([
            delivery('12', {
              stage: 'in_staging',
              turnOf: 'mim',
              missing: 'validar em staging',
              actions: ['validate_staging', 'move_card', 'update_base', 'something_new'],
              cardShouldBe: 'testes',
              behindBase: 3,
              card: 'SHOP-3',
              tag: 'v1.2.0',
              pipeline: 'success',
              hoursLogged: 1.5,
            }),
          ]),
        ),
    });
    const list = await screen.findByRole('list', { name: 'Entregas em voo de Shop' });
    expect(list).toHaveTextContent('Em homologação');
    expect(list).toHaveTextContent('sua vez');
    expect(list).toHaveTextContent('Falta: validar em staging');
    expect(list).toHaveTextContent('validar em homologação');
    expect(list).toHaveTextContent('mover o card para "testes"');
    expect(list).toHaveTextContent('atualizar com a base (3 commits atrás)');
    expect(list).toHaveTextContent('something_new');
    expect(list).toHaveTextContent('v1.2.0');
    expect(list).toHaveTextContent('pipeline verde');
    expect(list).toHaveTextContent('1,5 h lançadas');
    expect(within(list).getByRole('link', { name: 'feat: 12' })).toHaveAttribute(
      'href',
      'https://example.test/pull/12',
    );
    expect(within(list).getByRole('link', { name: 'card SHOP-3' })).toHaveAttribute(
      'href',
      '/projects/p1/work/SHOP-3',
    );
  });

  it('a turn of somebody else names the turn, and a stage nobody knows shows as it came', async () => {
    renderDeliveries({
      deliveries: () =>
        Promise.resolve(
          measured([
            delivery('9', { stage: 'on_the_moon', turnOf: 'time (tag)' }),
            delivery('8', { actions: ['move_card', 'update_base'] }),
          ]),
        ),
    });
    expect(await screen.findByText('vez de time (tag)')).toBeVisible();
    expect(screen.getByText('on_the_moon')).toBeVisible();
    expect(screen.getByText('mover o card')).toBeVisible();
    expect(screen.getByText('atualizar com a base')).toBeVisible();
    expect(screen.queryByText('sua vez')).toBeNull();
  });

  it('an address that is not a web address never becomes a link', async () => {
    renderDeliveries({
      deliveries: () => Promise.resolve(measured([delivery('9', { url: 'javascript:alert(1)' })])),
    });
    expect(await screen.findByText('feat: 9')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'feat: 9' })).toBeNull();
  });

  it('one that could not be measured says why, and the others stay', async () => {
    renderDeliveries({
      deliveries: () =>
        Promise.resolve(
          measured([
            delivery('5', { title: null, url: null, problem: 'não consegui ler a revisão' }),
            delivery('6'),
          ]),
        ),
    });
    expect(
      await screen.findByText('A medição desta entrega falhou: não consegui ler a revisão'),
    ).toBeVisible();
    expect(screen.getByText('Revisão sem título lido')).toBeVisible();
    expect(screen.getByRole('link', { name: 'feat: 6' })).toBeVisible();
  });

  it('measuring shows that it is busy, once, and then the new measurement with its warnings', async () => {
    let finish: (response: DeliveriesResponse) => void = () => undefined;
    const measureDeliveries = vi.fn<ApiClient['measureDeliveries']>().mockReturnValue(
      new Promise<DeliveriesResponse>((resolve) => {
        finish = resolve;
      }),
    );
    renderDeliveries({
      deliveries: () => Promise.resolve({ available: true, snapshot: null }),
      measureDeliveries,
    });
    const measure = await screen.findByRole('button', { name: 'Medir entregas de Shop' });
    await waitFor(() => {
      expect(measure).toBeEnabled();
    });
    measure.click();
    measure.click();
    expect(await screen.findByText('Medindo na hospedagem de código…')).toBeVisible();
    expect(measureDeliveries).toHaveBeenCalledTimes(1);
    finish(measured([delivery('12')], ['falta nag_after_hours']));
    expect(await screen.findByRole('link', { name: 'feat: 12' })).toBeVisible();
    expect(screen.getByText('falta nag_after_hours')).toBeVisible();
    expect(screen.getByText(/^medido /)).toBeVisible();
  });

  it('a measurement that fails says why and keeps the last one', async () => {
    const user = renderDeliveries({
      deliveries: () => Promise.resolve(measured([delivery('12')])),
      measureDeliveries: () => Promise.reject(new ApiError(502, 'failed', 'The skill timed out.')),
    });
    await user.click(await screen.findByRole('button', { name: 'Medir entregas de Shop' }));
    expect(await screen.findByText('The skill timed out.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'feat: 12' })).toBeVisible();
  });

  it('none in flight says so, and a page that cannot read offers to try again', async () => {
    const deliveries = vi
      .fn<ApiClient['deliveries']>()
      .mockRejectedValueOnce(new ApiError(500, 'failed', 'The data folder is locked.'))
      .mockResolvedValue(measured([]));
    const user = renderDeliveries({ deliveries });
    expect(await screen.findByText('The data folder is locked.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Nenhuma entrega em voo.')).toBeVisible();
  });
});
