import type {
  MeetingSummary,
  PlannableItem,
  PlanResponse,
  PlanState,
} from '@crowd-control/protocol';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/errors.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { meetingText } from './meetingText.ts';
import { dayLabel, hoursAsMinutes, localDay, movedWithin, summarySince } from './planDays.ts';
import { PlanningPage } from './PlanningPage.tsx';

const WEDNESDAY_NOON = new Date(2026, 10, 25, 12, 0);
const TODAY = '2026-11-25';
const TOMORROW = '2026-11-26';

function item(reference: string, extra: Partial<PlannableItem> = {}): PlannableItem {
  const id = `tasks:${reference}`;
  return {
    id,
    source: 'tasks',
    kind: 'task',
    reference,
    title: `Card ${reference}`,
    url: `https://board.test/${reference}`,
    status: { raw: 'ready to start', category: 'todo' },
    parentId: null,
    updatedAt: null,
    due: null,
    boardKey: reference,
    projectId: 'p1',
    connector: 'skills-bridge',
    key: `p1/skills-bridge/${id}`,
    workedMinutes: 0,
    ...extra,
  };
}

const key = (reference: string) => `p1/skills-bridge/tasks:${reference}`;

function response(plan: PlanState, items: PlannableItem[]): PlanResponse {
  return {
    plan,
    items,
    projects: [
      {
        projectId: 'p1',
        name: 'Loja',
        connectors: [
          {
            id: 'skills-bridge',
            name: 'Skills do projeto',
            capabilities: ['read', 'move', 'log_time'],
            sources: [
              { id: 'tasks', name: 'Board', state: { state: 'ok' } },
              { id: 'code', name: 'Revisões', state: { state: 'error', message: 'HTTP 401' } },
            ],
            syncedAt: '2026-11-25T11:58:00.000Z',
          },
        ],
        typical: { minutes: 120, measuredItems: 3 },
      },
    ],
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(WEDNESDAY_NOON);
});

afterEach(() => {
  vi.useRealTimers();
});

function renderPlanning(answer: PlanResponse, overrides: Parameters<typeof fakeClient>[0] = {}) {
  const orderPlanDay = vi.fn(() => Promise.resolve(answer));
  const estimatePlanItem = vi.fn(() => Promise.resolve(answer));
  renderWithPanel(<PlanningPage />, {
    client: fakeClient({
      plan: () => Promise.resolve(answer),
      orderPlanDay,
      estimatePlanItem,
      ...overrides,
    }),
  });
  return { orderPlanDay, estimatePlanItem };
}

describe('the planning screen', () => {
  it('shows today, the next working days and what is still to plan', async () => {
    renderPlanning(response({ days: {}, estimates: {} }, [item('SHOP-3')]));
    expect(await screen.findByRole('heading', { name: 'Hoje, 25 de nov.' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Amanhã, 26 de nov.' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'segunda-feira, 30 de nov.' })).toBeInTheDocument();
    const unplanned = screen.getByRole('region', { name: 'A planejar' });
    expect(within(unplanned).getByRole('link', { name: 'Card SHOP-3' })).toHaveAttribute(
      'href',
      '/projects/p1/work/SHOP-3',
    );
  });

  it('a source that failed says so with its reason, next to the ones that were read', async () => {
    renderPlanning(response({ days: {}, estimates: {} }, [item('SHOP-3')]));
    const sources = await screen.findByRole('list', { name: 'Fontes' });
    expect(sources).toHaveTextContent('Loja: Board lido · Revisões falhou (HTTP 401)');
  });

  it('planning an item for a day puts it at the end of that day', async () => {
    const user = userEvent.setup();
    const { orderPlanDay } = renderPlanning(
      response({ days: { [TOMORROW]: [key('A')] }, estimates: {} }, [item('A'), item('B')]),
    );
    await user.click(await screen.findByRole('button', { name: 'Opções de B' }));
    await user.click(screen.getByRole('menuitem', { name: 'Amanhã, 26 de nov.' }));
    expect(orderPlanDay).toHaveBeenCalledWith({ day: TOMORROW, itemKeys: [key('A'), key('B')] });
  });

  it('taking an item out of the plan names only that item', async () => {
    const user = userEvent.setup();
    const { orderPlanDay } = renderPlanning(
      response({ days: { [TODAY]: [key('A')] }, estimates: {} }, [item('A')]),
    );
    await user.click(await screen.findByRole('button', { name: 'Opções de A' }));
    await user.click(screen.getByRole('menuitem', { name: 'Tirar do plano' }));
    expect(orderPlanDay).toHaveBeenCalledWith({ day: null, itemKeys: [key('A')] });
  });

  it('moving an item down sends the new order of its day, and the last one cannot go down', async () => {
    const user = userEvent.setup();
    const { orderPlanDay } = renderPlanning(
      response({ days: { [TODAY]: [key('A'), key('B')] }, estimates: {} }, [item('A'), item('B')]),
    );
    expect(await screen.findByRole('button', { name: 'Descer B' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Descer A' }));
    expect(orderPlanDay).toHaveBeenCalledWith({ day: TODAY, itemKeys: [key('B'), key('A')] });
  });

  it("the person's estimate is sent in minutes, and clearing it sends nothing as the number", async () => {
    const user = userEvent.setup();
    const { estimatePlanItem } = renderPlanning(
      response({ days: { [TODAY]: [key('A')] }, estimates: { [key('A')]: 60 } }, [item('A')]),
    );
    const field = await screen.findByLabelText('Estimativa de A, em horas');
    expect(field).toHaveValue('1');
    await user.clear(field);
    await user.type(field, '1,5{Enter}');
    expect(estimatePlanItem).toHaveBeenLastCalledWith({ itemKey: key('A'), minutes: 90 });
    await user.clear(field);
    await user.tab();
    expect(estimatePlanItem).toHaveBeenLastCalledWith({ itemKey: key('A'), minutes: null });
  });

  it('an estimate that is not a number goes back to what it was and is not sent', async () => {
    const user = userEvent.setup();
    const { estimatePlanItem } = renderPlanning(
      response({ days: { [TODAY]: [key('A')] }, estimates: {} }, [item('A')]),
    );
    const field = await screen.findByLabelText('Estimativa de A, em horas');
    await user.type(field, 'muito{Enter}');
    expect(estimatePlanItem).not.toHaveBeenCalled();
    expect(field).toHaveValue('');
  });

  it('without a number of the person, the measured estimate shows and counts in the day', async () => {
    renderPlanning(
      response({ days: { [TODAY]: [key('A')] }, estimates: {} }, [
        item('A', { workedMinutes: 30 }),
      ]),
    );
    const today = await screen.findByRole('region', { name: 'Hoje, 25 de nov.' });
    expect(within(today).getByText('estimativa medida: 2 h')).toBeInTheDocument();
    expect(within(today).getByText('30 min trabalhadas')).toBeInTheDocument();
    expect(within(today).getByText('1 h 30 min restantes')).toBeInTheDocument();
  });

  it('an item that left the last read stays in its day, marked as such', async () => {
    renderPlanning(response({ days: { [TODAY]: [key('GONE-1')] }, estimates: {} }, []));
    const today = await screen.findByRole('region', { name: 'Hoje, 25 de nov.' });
    expect(within(today).getByText('Fora da última leitura')).toBeInTheDocument();
    expect(within(today).getByText('GONE-1')).toBeInTheDocument();
  });

  it('an item of a connector the screen never heard of is planned like any other', async () => {
    const note = item('N-1', {
      id: 'notes:N-1',
      source: 'notes',
      connector: 'notes',
      key: 'p1/notes/notes:N-1',
      boardKey: null,
      title: 'Ligar para o fornecedor',
    });
    renderPlanning(response({ days: {}, estimates: {} }, [note]));
    const unplanned = await screen.findByRole('region', { name: 'A planejar' });
    expect(within(unplanned).getByText('Ligar para o fornecedor')).toBeInTheDocument();
    expect(within(unplanned).queryByRole('link', { name: 'Ligar para o fornecedor' })).toBeNull();
  });

  it('logging hours is offered only for a card of a connector that logs time', async () => {
    const user = userEvent.setup();
    const note = item('N-1', { connector: 'notes', key: 'p1/notes/tasks:N-1', boardKey: null });
    renderPlanning(response({ days: {}, estimates: {} }, [item('A'), note]));
    await user.click(await screen.findByRole('button', { name: 'Opções de N-1' }));
    expect(screen.queryByRole('menuitem', { name: 'Lançar horas' })).toBeNull();
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Opções de A' }));
    expect(screen.getByRole('menuitem', { name: 'Lançar horas' })).toBeInTheDocument();
  });

  it('a failed change says so and leaves the plan as the service has it', async () => {
    const user = userEvent.setup();
    const answer = response({ days: {}, estimates: {} }, [item('A')]);
    renderPlanning(answer, {
      orderPlanDay: () => Promise.reject(new Error('the service is down')),
    });
    await user.click(await screen.findByRole('button', { name: 'Opções de A' }));
    await user.click(screen.getByRole('menuitem', { name: 'Hoje, 25 de nov.' }));
    expect(await screen.findByText('Não deu para mudar o plano.')).toBeInTheDocument();
  });
});

const SUMMARY: MeetingSummary = {
  since: '2026-11-24T03:00:00.000Z',
  until: '2026-11-25T15:00:00.000Z',
  projects: { p1: 'Loja' },
  moved: [
    {
      kind: 'card_moved',
      at: '2026-11-24T15:00:00.000Z',
      projectId: 'p1',
      reference: 'SHOP-3',
      title: 'Fornecedor',
      from: 'ready to start',
      to: 'desenvolvimento',
      reached: true,
    },
    {
      kind: 'hours_logged',
      at: '2026-11-24T16:00:00.000Z',
      projectId: 'p1',
      reference: 'SHOP-3',
      hours: 1.5,
    },
  ],
  waiting: [
    {
      projectId: 'p1',
      on: 'others',
      kind: 'review_waiting',
      reference: '#14',
      title: 'Totais',
      url: null,
    },
  ],
  blockers: [],
  running: [],
};

describe('the summary for the meeting', () => {
  it('is plain Portuguese, one line per fact, and says when a part is empty', () => {
    expect(meetingText(SUMMARY).split('\n\n').slice(1)).toEqual([
      'O que andou\n- Loja: SHOP-3 (Fornecedor) foi de "ready to start" para "desenvolvimento".\n- Loja: 1,5 h lançadas em SHOP-3.',
      'O que espera, e quem\n- Loja: a revisão #14 (Totais) espera a revisão de outra pessoa.',
      'O que trava\n- Nada.',
      'Rodando agora\n- Nada.',
    ]);
  });

  it('asks for the summary since the last working day and copies its text in the click', async () => {
    const user = userEvent.setup();
    const meetingSummary = vi.fn(() => Promise.resolve(SUMMARY));
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    renderPlanning(response({ days: {}, estimates: {} }, []), { meetingSummary });
    await user.click(await screen.findByRole('button', { name: 'Resumo para a reunião' }));
    const dialog = await screen.findByRole('dialog', { name: 'Resumo para a reunião' });
    expect(meetingSummary).toHaveBeenCalledWith(new Date(2026, 10, 24).toISOString());
    await within(dialog).findByText(/foi de "ready to start"/);
    await user.click(within(dialog).getByRole('button', { name: 'Copiar o resumo' }));
    expect(writeText).toHaveBeenCalledWith(meetingText(SUMMARY));
    expect(await within(dialog).findByText('Resumo copiado.')).toBeInTheDocument();
  });
});

describe('days and numbers of the plan', () => {
  it('reads hours with a comma or a dot and refuses what is not a positive number', () => {
    expect(hoursAsMinutes('1,5')).toBe(90);
    expect(hoursAsMinutes('0.25')).toBe(15);
    expect(hoursAsMinutes('')).toBeNull();
    expect(hoursAsMinutes('-2')).toBe('invalid');
  });

  it('moving the first item up changes nothing', () => {
    expect(movedWithin(['a', 'b'], 'a', -1)).toEqual(['a', 'b']);
    expect(movedWithin(['a', 'b', 'c'], 'c', -1)).toEqual(['a', 'c', 'b']);
  });

  it('names today and tomorrow, and the other days by the weekday', () => {
    expect(dayLabel(TODAY, TODAY)).toBe('Hoje, 25 de nov.');
    expect(dayLabel(TOMORROW, TODAY)).toBe('Amanhã, 26 de nov.');
    expect(dayLabel('2026-11-27', TODAY)).toBe('sexta-feira, 27 de nov.');
  });

  it('the summary of a Monday starts on the Friday before', () => {
    expect(summarySince(new Date(2026, 10, 30, 9).getTime())).toBe(
      new Date(2026, 10, 27).toISOString(),
    );
    expect(localDay(new Date(2026, 10, 30, 23, 30).getTime())).toBe('2026-11-30');
  });
});

describe('a plan that cannot be read', () => {
  it('says so and offers to read again', async () => {
    const user = userEvent.setup();
    const plan = vi
      .fn<() => Promise<PlanResponse>>()
      .mockRejectedValueOnce(new ApiError(502, 'failed', 'The queue skill did not answer.'))
      .mockResolvedValue(response({ days: {}, estimates: {} }, [item('A')]));
    renderWithPanel(<PlanningPage />, { client: fakeClient({ plan }) });
    await user.click(await screen.findByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'A planejar' })).toBeInTheDocument();
    });
  });
});
