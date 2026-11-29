import type { LoopLedger, LoopsResponse, LoopSummary } from '@crowd-control/protocol';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { sizesOfControls } from '../../testing/controlSizes.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { envelopes, shopRegistered } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { restoreViewport, stubViewportNarrowerThan } from '../../testing/viewport.ts';
import { LoopPage } from './LoopPage.tsx';
import { limitsSentence, LOOPS_REFRESH_MS } from './loopStatus.ts';
import { LoopsPage } from './LoopsPage.tsx';

const MS_PER_MINUTE = 1000 * 60; // 60 s
const MINUTES_PER_DAY = 60 * 24; // 1440

function ago(minutes: number): string {
  return new Date(Date.now() - minutes * MS_PER_MINUTE).toISOString();
}

function summary(scope: string, overrides: Partial<LoopSummary> = {}): LoopSummary {
  return {
    scope,
    title: `${scope} — Supplier form`,
    status: 'RUNNING',
    mode: 'performance',
    lastTick: ago(1),
    reportUrl: null,
    updatedAt: ago(1),
    counts: { done: 18, open: 0, inProgress: 1, blocked: 2, dropped: 0 },
    ...overrides,
  };
}

function listing(loops: LoopSummary[], overrides: Partial<LoopsResponse> = {}): LoopsResponse {
  return { available: true, loops, unreadable: [], ...overrides };
}

function ledger(overrides: Partial<LoopLedger> = {}): LoopLedger {
  return {
    schemaVersion: 1,
    scope: 'epic-9',
    title: 'epic-9 — Supplier form',
    status: 'PAUSED',
    mode: 'performance',
    lastTick: ago(30),
    reportUrl: null,
    limits: { devTotal: 5, devPerLane: 1, reviewers: 5 },
    startedAt: ago(90),
    endedAt: null,
    items: [
      { number: '1', title: 'Survey', state: 'done', lane: 'docs', deps: [], badDeps: [] },
      { number: '2', title: 'API', state: 'in progress', lane: 'back', deps: ['1'], badDeps: [] },
      { number: '3', title: 'Screen', state: 'open', lane: 'front', deps: ['1'], badDeps: [] },
      { number: '4', title: 'Docs', state: 'open', lane: 'docs', deps: ['2', '3'], badDeps: [] },
      { number: '5', title: 'Orphan', state: 'open', lane: 'front', deps: ['99'], badDeps: ['99'] },
    ],
    ready: ['3'],
    stuck: { '5': ['depende do item 99, que não existe'] },
    unreadableLines: 0,
    questions: [
      { text: 'Which centre?', blocking: true, askedAt: ago(20), answeredAt: null },
      { text: 'Old one', blocking: false, askedAt: ago(50), answeredAt: ago(40) },
    ],
    ...overrides,
  };
}

function question(text: string, blocking: boolean): LoopLedger['questions'][number] {
  return { text, blocking, askedAt: ago(15), answeredAt: null };
}

function shopStore() {
  const store = createPanelStore();
  for (const event of envelopes(shopRegistered)) store.getState().applyEvent(event);
  return store;
}

function renderLoops(overrides: Partial<ApiClient>, path = '/projects/p1/loops') {
  renderWithPanel(<LoopsPage />, {
    client: fakeClient(overrides),
    store: shopStore(),
    path,
    routePattern: '/projects/:projectId/loops',
  });
  return userEvent.setup();
}

function renderLoop(overrides: Partial<ApiClient>, path = '/projects/p1/loops/epic-9') {
  renderWithPanel(<LoopPage />, {
    client: fakeClient(overrides),
    store: shopStore(),
    path,
    routePattern: '/projects/:projectId/loops/:scope',
  });
  return { user: userEvent.setup() };
}

afterEach(() => {
  restoreViewport();
  window.localStorage.clear();
  vi.useRealTimers();
});

describe('limits of a loop', () => {
  it('read as one sentence, and no limit says so', () => {
    expect(limitsSentence({ devTotal: 5, devPerLane: 1, reviewers: 5 })).toBe(
      'até 5 em desenvolvimento, 1 por frente, 5 revisores',
    );
    expect(limitsSentence({ devTotal: null, devPerLane: null, reviewers: 3 })).toBe('3 revisores');
    expect(limitsSentence({ devTotal: null, devPerLane: null, reviewers: null })).toBe(
      'sem limite de agentes',
    );
  });
});

describe('loops of a project', () => {
  it('lists each loop as one link with its state, mode, counts and age', async () => {
    renderLoops({ loops: () => Promise.resolve(listing([summary('epic-9')])) });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Loops de Shop' }),
    ).toBeInTheDocument();
    const link = await screen.findByRole('link', { name: /epic-9.*Supplier form/ });
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(within(link).getByText('epic-9')).toHaveClass('font-mono');
    expect(within(link).getByText('Supplier form')).toBeVisible();
    expect(link).not.toHaveTextContent('—');
    expect(link).toHaveAttribute('href', '/projects/p1/loops/epic-9');
    expect(link).toHaveTextContent('Rodando');
    expect(link).toHaveTextContent('modo performance');
    expect(link).toHaveTextContent('18 prontos · 0 abertos · 1 em curso · 2 bloqueados');
    expect(link).toHaveTextContent(/atualizado /);
  });

  it.each([
    ['runs and beat a minute ago', { status: 'RUNNING' }, /Rodando$/],
    [
      'says it runs but last beat 19 days ago',
      { status: 'RUNNING', lastTick: ago(MINUTES_PER_DAY * 19) },
      /Parado há 19 dias$/,
    ],
    [
      'paused five days ago',
      { status: 'PAUSED — waits', updatedAt: ago(MINUTES_PER_DAY * 5) },
      /Pausado · espera você$/,
    ],
    [
      'paused two months ago',
      {
        status: 'PAUSED',
        lastTick: ago(MINUTES_PER_DAY * 62),
        updatedAt: ago(MINUTES_PER_DAY * 62),
      },
      /Pausado há 2 meses$/,
    ],
    ['is planned, in capitals', { status: 'PLANEJADO' }, /Planejado$/],
    ['has no state', { status: null }, /Sem estado$/],
    ['has a state of its own', { status: 'HALTED by hand' }, /Halted by hand$/],
  ] as const)(
    'a loop that %s shows it in words, never in capitals',
    async (_case, overrides, chip) => {
      renderLoops({ loops: () => Promise.resolve(listing([summary('epic-9', overrides)])) });
      const link = await screen.findByRole('link', { name: /epic-9/ });
      expect(within(link).getByText(chip)).toBeInTheDocument();
      expect(link).not.toHaveTextContent(/RUNNING|PAUSED|PLANEJADO|HALTED/);
    },
  );

  it('the order is: what waits for the person, what runs, what stopped, and the rest', async () => {
    renderLoops({
      loops: () =>
        Promise.resolve(
          listing([
            summary('old-pause', {
              status: 'PAUSED',
              lastTick: ago(MINUTES_PER_DAY * 62),
              updatedAt: ago(MINUTES_PER_DAY * 62),
            }),
            summary('stalled', { status: 'RUNNING', lastTick: ago(MINUTES_PER_DAY * 3) }),
            summary('running'),
            summary('waiting', { status: 'PAUSED' }),
            summary('planned', { status: 'PLANNED' }),
          ]),
        ),
    });
    const names = (await screen.findAllByRole('link')).map(
      (link) => /^[a-z-]+/.exec(link.textContent)?.[0],
    );
    expect(names).toEqual(['waiting', 'running', 'stalled', 'planned', 'old-pause']);
  });

  it('finished loops stay out until asked for, and the filter says how many they are', async () => {
    const user = renderLoops({
      loops: () =>
        Promise.resolve(
          listing([
            summary('epic-1'),
            summary('epic-2', { status: 'DONE' }),
            summary('epic-3', { status: 'CONCLUÍDO' }),
          ]),
        ),
    });
    await screen.findByRole('link', { name: /epic-1/ });
    expect(screen.queryByRole('link', { name: /epic-2/ })).toBeNull();
    expect(screen.getByText('2 concluídos')).toBeVisible();
    await user.click(screen.getByRole('checkbox', { name: 'Mostrar concluídos' }));
    expect(screen.getByRole('link', { name: /epic-2/ })).toHaveTextContent('Concluído');
    expect(screen.getByRole('link', { name: /epic-3/ })).toBeInTheDocument();
  });

  it('with every loop finished, the page says so instead of looking empty', async () => {
    renderLoops({
      loops: () => Promise.resolve(listing([summary('epic-2', { status: 'DONE' })])),
    });
    expect(await screen.findByText('Todos os loops deste projeto estão concluídos.')).toBeVisible();
  });

  it('the delivery report is a link of its own, beside the link of the loop', async () => {
    renderLoops({
      loops: () =>
        Promise.resolve(
          listing([summary('epic-9', { reportUrl: 'https://example.test/reports/epic-9' })]),
        ),
    });
    const report = await screen.findByRole('link', { name: 'Relatório de entrega' });
    expect(report).toHaveAttribute('href', 'https://example.test/reports/epic-9');
    expect(report).toHaveAttribute('target', '_blank');
    expect(report).toHaveAttribute('rel', 'noopener noreferrer');
    const loop = screen.getByRole('link', { name: /epic-9.*Supplier form/ });
    expect(loop.contains(report)).toBe(false);
  });

  it('a report address that is not a web address is not a link', async () => {
    renderLoops({
      loops: () => Promise.resolve(listing([summary('epic-9', { reportUrl: 'javascript:1' })])),
    });
    await screen.findByRole('link', { name: /epic-9/ });
    expect(screen.queryByRole('link', { name: 'Relatório de entrega' })).toBeNull();
  });

  it('a project without the loop skill says so', async () => {
    renderLoops({ loops: () => Promise.resolve(listing([], { available: false })) });
    expect(await screen.findByText('Este projeto não tem a skill de loop.')).toBeVisible();
  });

  it('a project with the skill and no loop says so', async () => {
    renderLoops({ loops: () => Promise.resolve(listing([])) });
    expect(await screen.findByText('Nenhum loop neste projeto ainda.')).toBeVisible();
  });

  it('ledgers that could not be read are counted', async () => {
    renderLoops({
      loops: () =>
        Promise.resolve(listing([summary('epic-1')], { unreadable: ['broken.md', 'other.md'] })),
    });
    expect(await screen.findByText('2 registros não puderam ser lidos.')).toBeVisible();
  });

  it('the list is read again every five seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const loops = vi.fn<ApiClient['loops']>().mockResolvedValue(listing([summary('epic-1')]));
    renderLoops({ loops });
    await screen.findByRole('link', { name: /epic-1/ });
    expect(loops).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(LOOPS_REFRESH_MS));
    expect(loops).toHaveBeenCalledTimes(2);
  });

  it('a loop that says it runs turns into stopped as time passes, without a new answer', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fresh = listing([summary('epic-1', { lastTick: ago(0), liveTickSeconds: 60 })]);
    renderLoops({ loops: () => Promise.resolve(fresh) });
    expect(await screen.findByRole('link', { name: /epic-1/ })).toHaveTextContent('Rodando');
    await act(() => vi.advanceTimersByTimeAsync(MS_PER_MINUTE * 2));
    expect(screen.getByRole('link', { name: /epic-1/ })).toHaveTextContent(/Parado há/);
  });

  it('a service that fails shows what it said and tries again on request', async () => {
    const loops = vi
      .fn<ApiClient['loops']>()
      .mockRejectedValueOnce(
        new ApiError({
          status: 502,
          code: 'skill_failed',
          message: 'The loop skill did not answer.',
        }),
      )
      .mockResolvedValue(listing([summary('epic-1')]));
    const user = renderLoops({ loops });
    expect(await screen.findByText('The loop skill did not answer.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('link', { name: /epic-1/ })).toBeInTheDocument();
  });

  it('a project the panel does not know explains itself', () => {
    renderLoops({ loops: () => Promise.resolve(listing([])) }, '/projects/unknown/loops');
    expect(screen.getByText('Projeto não encontrado')).toBeVisible();
  });
});

describe('closing a loop from the list', () => {
  it('the menu of a row asks before giving the loop as done, with the focus on cancel', async () => {
    const setLoopStatus = vi
      .fn<ApiClient['setLoopStatus']>()
      .mockResolvedValue(ledger({ status: 'DONE' }));
    const loops = vi
      .fn<ApiClient['loops']>()
      .mockResolvedValue(listing([summary('epic-9', { status: 'PAUSED' })]));
    const user = renderLoops({ loops, setLoopStatus });
    await user.click(
      await screen.findByRole('button', { name: 'Opções de epic-9 — Supplier form' }),
    );
    await user.click(screen.getByRole('menuitem', { name: 'Concluir o loop' }));
    const dialog = screen.getByRole('dialog', { name: 'Concluir o loop' });
    expect(dialog).toHaveTextContent('Dar epic-9 — Supplier form como concluído?');
    expect(dialog).toHaveTextContent('Este loop ainda tem 3 itens abertos. Eles ficam como estão.');
    expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toHaveFocus();
    expect(setLoopStatus).not.toHaveBeenCalled();

    const readsBefore = loops.mock.calls.length;
    await user.click(within(dialog).getByRole('button', { name: 'Concluir' }));
    expect(setLoopStatus).toHaveBeenCalledWith({
      projectId: 'p1',
      scope: 'epic-9',
      status: 'done',
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Concluir o loop' })).toBeNull();
    });
    await waitFor(() => {
      expect(loops.mock.calls.length).toBeGreaterThan(readsBefore);
    });
  });

  it('cancelling changes nothing', async () => {
    const setLoopStatus = vi.fn<ApiClient['setLoopStatus']>();
    const user = renderLoops({
      loops: () => Promise.resolve(listing([summary('epic-9')])),
      setLoopStatus,
    });
    await user.click(await screen.findByRole('button', { name: /^Opções de epic-9/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Concluir o loop' }));
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(setLoopStatus).not.toHaveBeenCalled();
  });

  it('Escape closes the dialog and changes nothing', async () => {
    const setLoopStatus = vi.fn<ApiClient['setLoopStatus']>();
    const user = renderLoops({
      loops: () => Promise.resolve(listing([summary('epic-9')])),
      setLoopStatus,
    });
    await user.click(await screen.findByRole('button', { name: /^Opções de epic-9/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Concluir o loop' }));
    expect(screen.getByRole('dialog', { name: 'Concluir o loop' })).toBeVisible();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(setLoopStatus).not.toHaveBeenCalled();
  });

  it('a refusal of the service shows what it said, inside the dialog', async () => {
    const setLoopStatus = vi
      .fn<ApiClient['setLoopStatus']>()
      .mockRejectedValue(
        new ApiError({ status: 400, code: 'loop_running', message: 'A session owns this ledger.' }),
      );
    const user = renderLoops({
      loops: () => Promise.resolve(listing([summary('epic-9', { status: 'PAUSED' })])),
      setLoopStatus,
    });
    await user.click(await screen.findByRole('button', { name: /^Opções de epic-9/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Concluir o loop' }));
    const dialog = screen.getByRole('dialog', { name: 'Concluir o loop' });
    await user.click(within(dialog).getByRole('button', { name: 'Concluir' }));
    expect(await within(dialog).findByText('A session owns this ledger.')).toBeVisible();
    expect(within(dialog).getByRole('button', { name: 'Concluir' })).toBeEnabled();
  });

  it('a finished loop offers to be reopened, and goes back to paused without asking', async () => {
    const setLoopStatus = vi.fn<ApiClient['setLoopStatus']>().mockResolvedValue(ledger());
    const user = renderLoops({
      loops: () => Promise.resolve(listing([summary('epic-9', { status: 'DONE' })])),
      setLoopStatus,
    });
    await user.click(await screen.findByRole('checkbox', { name: 'Mostrar concluídos' }));
    await user.click(screen.getByRole('button', { name: /^Opções de epic-9/ }));
    expect(screen.queryByRole('menuitem', { name: 'Concluir o loop' })).toBeNull();
    await user.click(screen.getByRole('menuitem', { name: 'Reabrir o loop' }));
    expect(setLoopStatus).toHaveBeenCalledWith({
      projectId: 'p1',
      scope: 'epic-9',
      status: 'paused',
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('one loop', () => {
  it('a loop whose title is only its key shows the key once, as the title', async () => {
    renderLoop({ loop: () => Promise.resolve(ledger({ title: 'epic-9' })) });
    expect(await screen.findByRole('heading', { level: 1, name: 'epic-9' })).toBeVisible();
    expect(screen.getAllByText('epic-9')).toHaveLength(1);
  });

  it('opens with its title, state, mode, limits and last beat', async () => {
    renderLoop({ loop: () => Promise.resolve(ledger()) });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Supplier form' }),
    ).toBeInTheDocument();
    expect(screen.getByText('epic-9')).toHaveClass('font-mono');
    expect(screen.getByText('Pausado · espera você')).toBeVisible();
    expect(screen.getByText('modo performance')).toBeVisible();
    expect(screen.getByText('até 5 em desenvolvimento, 1 por frente, 5 revisores')).toBeVisible();
    expect(screen.getByText(/^última batida /)).toBeVisible();
  });

  it('a loop that waits for the person says so', async () => {
    renderLoop({ loop: () => Promise.resolve(ledger()) });
    expect(await screen.findByText('O loop está pausado e espera você.')).toBeVisible();
  });

  it('a loop paused long ago does not claim to wait for anybody', async () => {
    renderLoop({
      loop: () => Promise.resolve(ledger({ lastTick: ago(MINUTES_PER_DAY * 62) })),
    });
    expect(await screen.findByText(/^Pausado há 2 meses$/)).toBeVisible();
    expect(screen.queryByText('O loop está pausado e espera você.')).toBeNull();
  });

  it('a loop that says it runs but stopped beating says when it stopped', async () => {
    renderLoop({
      loop: () =>
        Promise.resolve(ledger({ status: 'RUNNING', lastTick: ago(MINUTES_PER_DAY * 19) })),
    });
    expect(
      await screen.findByText('Este loop parou sem ser fechado. A última batida foi há 19 dias.'),
    ).toBeVisible();
    expect(screen.queryByText('O loop está pausado e espera você.')).toBeNull();
  });

  it('lists the questions still open, marks the ones that block and hides the answered', async () => {
    renderLoop({ loop: () => Promise.resolve(ledger()) });
    const questions = await screen.findByRole('region', { name: 'Perguntas abertas' });
    expect(within(questions).getByText('Which centre?')).toBeVisible();
    expect(within(questions).getByText('bloqueia')).toBeVisible();
    expect(within(questions).getByText(/^feita /)).toBeVisible();
    expect(within(questions).queryByText('Old one')).toBeNull();
    expect(within(questions).queryByRole('button', { name: 'Ver todas' })).toBeNull();
  });

  it('many open questions shrink to one row, keeping the one a waiting loop waits for', async () => {
    const { user } = renderLoop({
      loop: () =>
        Promise.resolve(
          ledger({
            questions: [
              question('Does the filter keep the choice?', false),
              question('Which centre?', true),
              question('Which unit?', true),
            ],
          }),
        ),
    });
    const questions = await screen.findByRole('region', { name: 'Perguntas abertas' });
    expect(within(questions).getByText('3 perguntas abertas, 2 bloqueiam')).toBeVisible();
    expect(within(questions).getByText('Which centre?')).toBeVisible();
    expect(within(questions).queryByText('Which unit?')).toBeNull();
    expect(within(questions).queryByText('Does the filter keep the choice?')).toBeNull();

    await user.click(within(questions).getByRole('button', { name: 'Ver todas' }));
    expect(within(questions).getAllByRole('listitem')).toHaveLength(3);
    await user.click(within(questions).getByRole('button', { name: 'Ver menos' }));
    expect(within(questions).getAllByRole('listitem')).toHaveLength(1);
  });

  it('many open questions of a loop that does not wait show only the count', async () => {
    renderLoop({
      loop: () =>
        Promise.resolve(
          ledger({
            status: 'RUNNING',
            lastTick: ago(1),
            questions: [question('One?', false), question('Two?', false), question('Three?', true)],
          }),
        ),
    });
    const questions = await screen.findByRole('region', { name: 'Perguntas abertas' });
    expect(within(questions).getByText('3 perguntas abertas, 1 bloqueia')).toBeVisible();
    expect(within(questions).queryByRole('listitem')).toBeNull();
  });

  it('with no open question the region is not there', async () => {
    renderLoop({ loop: () => Promise.resolve(ledger({ questions: [] })) });
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('region', { name: 'Perguntas abertas' })).toBeNull();
  });

  it('what can start now is one click away: it opens the item', async () => {
    const { user } = renderLoop({ loop: () => Promise.resolve(ledger()) });
    const ready = await screen.findByRole('region', { name: 'Pode começar agora' });
    await user.click(within(ready).getByRole('button', { name: '3 · Screen' }));
    expect(screen.getByRole('region', { name: '3 · Screen' })).toHaveFocus();
    expect(screen.getByRole('button', { name: '3 · Screen, pode começar' })).toHaveAttribute(
      'aria-current',
      'true',
    );
  });

  it('one button goes to the first item that runs or can start', async () => {
    const { user } = renderLoop({ loop: () => Promise.resolve(ledger()) });
    const goToActive = await screen.findByRole('button', {
      name: 'Ir para o que roda ou pode começar',
    });
    expect(sizesOfControls([goToActive])).toEqual(['md']);
    await user.click(goToActive);
    expect(screen.getByRole('button', { name: '2 · API, rodando' })).toHaveFocus();
  });

  it('in the list, the same button goes to the row of that item', async () => {
    const { user } = renderLoop({ loop: () => Promise.resolve(ledger()) });
    await user.click(await screen.findByRole('radio', { name: 'Lista' }));
    await user.click(screen.getByRole('button', { name: 'Ir para o que roda ou pode começar' }));
    const list = screen.getByRole('list', { name: 'Itens do loop' });
    expect(within(list).getByRole('button', { name: '2 · API' })).toHaveFocus();
  });

  it('a loop where nothing runs or can start has no such button', async () => {
    renderLoop({
      loop: () =>
        Promise.resolve(
          ledger({
            ready: [],
            items: [
              { number: '1', title: 'Survey', state: 'done', lane: 'docs', deps: [], badDeps: [] },
            ],
          }),
        ),
    });
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('button', { name: 'Ir para o que roda ou pode começar' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Pode começar agora' })).toBeNull();
  });

  it('counts the lines of the ledger that could not be read', async () => {
    renderLoop({ loop: () => Promise.resolve(ledger({ unreadableLines: 3 })) });
    expect(await screen.findByText('3 linhas do registro não puderam ser lidas.')).toBeVisible();
  });

  it('links to the delivery report when the loop has one', async () => {
    renderLoop({
      loop: () => Promise.resolve(ledger({ reportUrl: 'https://example.test/reports/epic-9' })),
    });
    const report = await screen.findByRole('link', { name: 'Relatório de entrega' });
    expect(report).toHaveAttribute('href', 'https://example.test/reports/epic-9');
    expect(report).toHaveAttribute('target', '_blank');
    expect(report).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('a report address that does not leave the panel is not a link', async () => {
    renderLoop({ loop: () => Promise.resolve(ledger({ reportUrl: 'javascript:alert(1)' })) });
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('link', { name: 'Relatório de entrega' })).toBeNull();
  });

  it('draws the items as a graph, each one a button named by number, title and state', async () => {
    renderLoop({ loop: () => Promise.resolve(ledger()) });
    const graph = await screen.findByRole('group', { name: 'Grafo do loop' });
    expect(
      within(graph)
        .getAllByRole('button', { name: /^\d · / })
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual([
      '1 · Survey, concluído',
      '4 · Docs, pendente',
      '2 · API, rodando',
      '5 · Orphan, bloqueado',
      '3 · Screen, pode começar',
    ]);
  });

  it('the same items read as a list, with what each one waits for', async () => {
    const { user } = renderLoop({ loop: () => Promise.resolve(ledger()) });
    await user.click(await screen.findByRole('radio', { name: 'Lista' }));
    const rows = within(screen.getByRole('list', { name: 'Itens do loop' })).getAllByRole(
      'listitem',
    );
    const rowOf = (title: string) => {
      const row = rows.find((candidate) =>
        within(candidate).queryByRole('button', { name: new RegExp(`· ${title}$`) }),
      );
      if (!row) throw new Error(`no row for ${title}`);
      return row;
    };
    expect(rowOf('Docs')).toHaveTextContent('Depende de: 2 · API, 3 · Screen');
    expect(rowOf('Orphan')).toHaveTextContent('depende do item 99, que não existe');
    expect(rowOf('Screen')).toHaveTextContent('Pode começar');
    expect(screen.queryByRole('group', { name: 'Grafo do loop' })).toBeNull();
  });

  it('the choice of presentation is kept for the next visit', async () => {
    const { user } = renderLoop({ loop: () => Promise.resolve(ledger()) });
    await user.click(await screen.findByRole('radio', { name: 'Lista' }));
    expect(window.localStorage.getItem('crowd-control:flow-presentation')).toBe('list');
  });

  it('on a narrow screen the loop is a list and there is nothing to choose', async () => {
    stubViewportNarrowerThan('md', 'shell', 'lg', 'panel');
    renderLoop({ loop: () => Promise.resolve(ledger()) });
    expect(await screen.findByRole('list', { name: 'Itens do loop' })).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Apresentação' })).toBeNull();
  });

  it('picking an item opens its detail: state, lane, what it needs and why it is stuck', async () => {
    const { user } = renderLoop({ loop: () => Promise.resolve(ledger()) });
    await user.click(await screen.findByRole('button', { name: '5 · Orphan, bloqueado' }));
    const detail = screen.getByRole('region', { name: '5 · Orphan' });
    expect(detail).toHaveFocus();
    expect(within(detail).getByText('Bloqueado')).toBeVisible();
    expect(within(detail).getByText('front')).toBeVisible();
    expect(within(detail).getByText('depende do item 99, que não existe')).toBeVisible();

    await user.click(screen.getByRole('button', { name: '4 · Docs, pendente' }));
    const other = screen.getByRole('region', { name: '4 · Docs' });
    expect(within(other).getByText('2 · API, 3 · Screen')).toBeVisible();
  });

  it('the detail closes and gives the focus back to the item', async () => {
    const { user } = renderLoop({ loop: () => Promise.resolve(ledger()) });
    const item = await screen.findByRole('button', { name: '5 · Orphan, bloqueado' });
    await user.click(item);
    await user.click(screen.getByRole('button', { name: 'Fechar o detalhe' }));
    expect(screen.queryByRole('region', { name: '5 · Orphan' })).toBeNull();
    await waitFor(() => {
      expect(item).toHaveFocus();
    });
  });

  it('a loop that is gone says so and leads back to the list', async () => {
    renderLoop({
      loop: () =>
        Promise.reject(new ApiError({ status: 404, code: 'not_found', message: 'No such loop.' })),
    });
    expect(await screen.findByText('Este loop não existe mais.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Todos os loops' })).toHaveAttribute(
      'href',
      '/projects/p1/loops',
    );
  });

  it('a skill that fails shows what the service said and tries again on request', async () => {
    const loop = vi
      .fn<ApiClient['loop']>()
      .mockRejectedValueOnce(
        new ApiError({ status: 502, code: 'skill_failed', message: 'The ledger script failed.' }),
      )
      .mockResolvedValue(ledger());
    const { user } = renderLoop({ loop });
    expect(await screen.findByText('The ledger script failed.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Supplier form' }),
    ).toBeInTheDocument();
  });
});

describe('changing an item of a loop', () => {
  const screenDone = () =>
    ledger({
      ready: [],
      items: ledger().items.map((item) =>
        item.number === '3' ? { ...item, state: 'done' } : item,
      ),
    });

  it('an open item can be given as done, and the graph follows the answer at once', async () => {
    const markLoopItem = vi.fn<ApiClient['markLoopItem']>().mockResolvedValue(screenDone());
    const loop = vi.fn<ApiClient['loop']>().mockResolvedValue(ledger());
    const { user } = renderLoop({ loop, markLoopItem });
    await user.click(await screen.findByRole('button', { name: '3 · Screen, pode começar' }));
    const detail = screen.getByRole('region', { name: '3 · Screen' });
    await user.click(within(detail).getByRole('button', { name: 'Marcar como concluído' }));
    expect(markLoopItem).toHaveBeenCalledWith({
      projectId: 'p1',
      scope: 'epic-9',
      itemNumber: '3',
      state: 'done',
    });
    expect(
      await screen.findByRole('button', { name: '3 · Screen, concluído' }),
    ).toBeInTheDocument();
    expect(loop).toHaveBeenCalledTimes(1);
    expect(within(detail).getByRole('button', { name: 'Reabrir item' })).toBeEnabled();
    expect(within(detail).queryByRole('button', { name: 'Marcar como concluído' })).toBeNull();
  });

  it('an open item can be dropped, and a closed one reopened', async () => {
    const markLoopItem = vi.fn<ApiClient['markLoopItem']>().mockResolvedValue(ledger());
    const { user } = renderLoop({ loop: () => Promise.resolve(ledger()), markLoopItem });
    await user.click(await screen.findByRole('button', { name: '5 · Orphan, bloqueado' }));
    await user.click(screen.getByRole('button', { name: 'Descartar item' }));
    expect(markLoopItem).toHaveBeenLastCalledWith({
      projectId: 'p1',
      scope: 'epic-9',
      itemNumber: '5',
      state: 'dropped',
    });

    await user.click(screen.getByRole('button', { name: '1 · Survey, concluído' }));
    await user.click(await screen.findByRole('button', { name: 'Reabrir item' }));
    expect(markLoopItem).toHaveBeenLastCalledWith({
      projectId: 'p1',
      scope: 'epic-9',
      itemNumber: '1',
      state: 'open',
    });
  });

  it('an item an agent is on offers no change', async () => {
    const { user } = renderLoop({ loop: () => Promise.resolve(ledger()) });
    await user.click(await screen.findByRole('button', { name: '2 · API, rodando' }));
    const detail = screen.getByRole('region', { name: '2 · API' });
    expect(within(detail).queryByRole('button', { name: /Marcar|Descartar|Reabrir/ })).toBeNull();
  });

  it('while the change is on its way the button says so and nothing else can be changed', async () => {
    const markLoopItem = vi
      .fn<ApiClient['markLoopItem']>()
      .mockReturnValue(new Promise<LoopLedger>(() => undefined));
    const { user } = renderLoop({ loop: () => Promise.resolve(ledger()), markLoopItem });
    await user.click(await screen.findByRole('button', { name: '3 · Screen, pode começar' }));
    await user.click(screen.getByRole('button', { name: 'Marcar como concluído' }));
    expect(await screen.findByRole('button', { name: 'Gravando…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Descartar item' })).toBeDisabled();
  });

  it('two clicks before the screen redraws change once', async () => {
    const markLoopItem = vi
      .fn<ApiClient['markLoopItem']>()
      .mockReturnValue(new Promise<LoopLedger>(() => undefined));
    const { user } = renderLoop({ loop: () => Promise.resolve(ledger()), markLoopItem });
    await user.click(await screen.findByRole('button', { name: '3 · Screen, pode começar' }));
    const mark = screen.getByRole('button', { name: 'Marcar como concluído' });
    mark.click();
    mark.click();
    await waitFor(() => {
      expect(markLoopItem).toHaveBeenCalledTimes(1);
    });
    await screen.findByRole('button', { name: 'Gravando…' });
    expect(markLoopItem).toHaveBeenCalledTimes(1);
  });

  it('a refusal of the service shows what it said next to the buttons', async () => {
    const markLoopItem = vi.fn<ApiClient['markLoopItem']>().mockRejectedValue(
      new ApiError({
        status: 400,
        code: 'skill_refused',
        message: 'Item 3 has open dependencies.',
      }),
    );
    const { user } = renderLoop({ loop: () => Promise.resolve(ledger()), markLoopItem });
    await user.click(await screen.findByRole('button', { name: '3 · Screen, pode começar' }));
    const detail = screen.getByRole('region', { name: '3 · Screen' });
    await user.click(within(detail).getByRole('button', { name: 'Marcar como concluído' }));
    expect(await within(detail).findByText('Item 3 has open dependencies.')).toBeVisible();
    expect(within(detail).getByRole('button', { name: 'Marcar como concluído' })).toBeEnabled();
  });

  it('a loop that runs right now locks every change and says who to ask', async () => {
    const { user } = renderLoop({
      loop: () => Promise.resolve(ledger({ status: 'RUNNING', lastTick: ago(1) })),
    });
    expect(
      await screen.findByText('O loop está rodando agora. Peça ao agente que o conduz.'),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Concluir o loop' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: '3 · Screen, pode começar' }));
    expect(screen.getByRole('button', { name: 'Marcar como concluído' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Descartar item' })).toBeDisabled();
  });
});

describe('pausing, resuming and changing the mode of a loop', () => {
  const modes: LoopLedger['modes'] = [
    { name: 'economic', limits: { devTotal: 1, devPerLane: 1, reviewers: 3 } },
    { name: 'balanced', limits: { devTotal: 5, devPerLane: 1, reviewers: 5 } },
  ];
  const stalled = () => ledger({ status: 'RUNNING', lastTick: ago(90), modes, mode: 'balanced' });

  it('a stalled loop is paused with the question that waits, in one line the skill accepts', async () => {
    const pauseLoop = vi.fn<ApiClient['pauseLoop']>().mockResolvedValue(ledger());
    const { user } = renderLoop({ loop: () => Promise.resolve(stalled()), pauseLoop });
    await user.click(await screen.findByRole('button', { name: 'Pausar o loop' }));
    const dialog = screen.getByRole('dialog', { name: 'Pausar o loop' });
    const confirm = within(dialog).getByRole('button', { name: 'Pausar o loop' });
    expect(confirm).toBeDisabled();
    const field = within(dialog).getByRole('textbox', { name: 'O que o loop espera?' });
    await user.type(field, 'Qual centro? | urgente{Enter}hoje');
    expect(field).toHaveValue('Qual centro?   urgente hoje');
    await user.click(confirm);
    expect(pauseLoop).toHaveBeenCalledWith({
      projectId: 'p1',
      scope: 'epic-9',
      question: 'Qual centro?   urgente hoje',
    });
    expect(await screen.findByRole('button', { name: 'Retomar o loop' })).toBeVisible();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a blank question pauses nothing', async () => {
    const { user } = renderLoop({ loop: () => Promise.resolve(stalled()) });
    await user.click(await screen.findByRole('button', { name: 'Pausar o loop' }));
    const dialog = screen.getByRole('dialog', { name: 'Pausar o loop' });
    await user.type(within(dialog).getByRole('textbox'), '   ');
    expect(within(dialog).getByRole('button', { name: 'Pausar o loop' })).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Escape closes the pause dialog without pausing', async () => {
    const pauseLoop = vi.fn<ApiClient['pauseLoop']>();
    const paused = renderLoop({ loop: () => Promise.resolve(stalled()), pauseLoop });
    await paused.user.click(await screen.findByRole('button', { name: 'Pausar o loop' }));
    expect(screen.getByRole('dialog', { name: 'Pausar o loop' })).toBeVisible();
    await paused.user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(pauseLoop).not.toHaveBeenCalled();
  });

  it('Escape closes the resume dialog without resuming', async () => {
    const resumeLoop = vi.fn<ApiClient['resumeLoop']>();
    const resumed = renderLoop({ loop: () => Promise.resolve(ledger()), resumeLoop });
    await resumed.user.click(await screen.findByRole('button', { name: 'Retomar o loop' }));
    expect(screen.getByRole('dialog', { name: 'Retomar o loop' })).toBeVisible();
    await resumed.user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(resumeLoop).not.toHaveBeenCalled();
  });

  it('resuming says that no agent starts by itself and what an item in progress means', async () => {
    const resumeLoop = vi
      .fn<ApiClient['resumeLoop']>()
      .mockResolvedValue(ledger({ status: 'RUNNING', lastTick: ago(0) }));
    const { user } = renderLoop({ loop: () => Promise.resolve(ledger()), resumeLoop });
    await user.click(await screen.findByRole('button', { name: 'Retomar o loop' }));
    const dialog = screen.getByRole('dialog', { name: 'Retomar o loop' });
    expect(dialog).toHaveTextContent('Nenhum agente começa sozinho.');
    expect(dialog).toHaveTextContent('Há 1 item em curso.');
    expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'Só retomar' }));
    expect(resumeLoop).toHaveBeenCalledWith('p1', 'epic-9');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('resuming offers no request to an agent: the conversation lives in the terminal', async () => {
    const { user } = renderLoop({ loop: () => Promise.resolve(ledger()) });
    await user.click(await screen.findByRole('button', { name: 'Retomar o loop' }));
    const dialog = screen.getByRole('dialog', { name: 'Retomar o loop' });
    expect(within(dialog).getByRole('button', { name: 'Só retomar' })).toBeEnabled();
    expect(within(dialog).queryByRole('button', { name: 'Retomar e pedir ao agente' })).toBeNull();
  });

  it('a resume the service refuses says why and keeps the dialog', async () => {
    const { user } = renderLoop({
      loop: () => Promise.resolve(ledger()),
      resumeLoop: () =>
        Promise.reject(
          new ApiError({ status: 400, code: 'refused', message: 'This loop is running now.' }),
        ),
    });
    await user.click(await screen.findByRole('button', { name: 'Retomar o loop' }));
    await user.click(screen.getByRole('button', { name: 'Só retomar' }));
    expect(await screen.findByText('This loop is running now.')).toBeVisible();
    expect(screen.getByRole('dialog', { name: 'Retomar o loop' })).toBeVisible();
  });

  it('the mode changes to another of the skill, each with what it allows', async () => {
    const setLoopMode = vi
      .fn<ApiClient['setLoopMode']>()
      .mockResolvedValue({ ...stalled(), mode: 'economic' });
    const { user } = renderLoop({ loop: () => Promise.resolve(stalled()), setLoopMode });
    await user.click(await screen.findByRole('button', { name: 'Modo · equilibrado' }));
    const economic = screen.getByRole('menuitemradio', { name: /econômico/ });
    expect(economic).toHaveTextContent('até 1 em desenvolvimento, 1 por frente, 3 revisores');
    expect(screen.getByRole('menuitemradio', { name: /equilibrado/ })).toBeChecked();
    await user.click(economic);
    expect(setLoopMode).toHaveBeenCalledWith({
      projectId: 'p1',
      scope: 'epic-9',
      mode: 'economic',
    });
    expect(await screen.findByRole('button', { name: 'Modo · econômico' })).toBeVisible();
  });

  it('choosing the mode it already has changes nothing', async () => {
    const setLoopMode = vi.fn<ApiClient['setLoopMode']>();
    const { user } = renderLoop({ loop: () => Promise.resolve(stalled()), setLoopMode });
    await user.click(await screen.findByRole('button', { name: 'Modo · equilibrado' }));
    await user.click(screen.getByRole('menuitemradio', { name: /equilibrado/ }));
    expect(setLoopMode).not.toHaveBeenCalled();
  });

  it('a skill that does not list its modes shows the mode without offering another', async () => {
    renderLoop({ loop: () => Promise.resolve(ledger()) });
    expect(await screen.findByText('modo performance')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'modo performance' })).toBeNull();
  });

  it('a loop that runs right now can be neither paused nor given another mode', async () => {
    renderLoop({
      loop: () =>
        Promise.resolve(ledger({ status: 'RUNNING', lastTick: ago(1), modes, mode: 'balanced' })),
    });
    expect(await screen.findByRole('button', { name: 'Pausar o loop' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Modo · equilibrado' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Retomar o loop' })).toBeNull();
  });

  it.each([
    ['done', 'DONE'],
    ['planned', 'PLANEJADO'],
  ])('a loop that is %s is neither paused nor resumed', async (_kind, status) => {
    renderLoop({ loop: () => Promise.resolve(ledger({ status, modes })) });
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('button', { name: 'Pausar o loop' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retomar o loop' })).toBeNull();
  });
});

describe('closing a loop from its page', () => {
  it('concluding asks first, says how many items stay open, and then offers to reopen', async () => {
    const setLoopStatus = vi
      .fn<ApiClient['setLoopStatus']>()
      .mockResolvedValue(ledger({ status: 'DONE' }));
    const { user } = renderLoop({ loop: () => Promise.resolve(ledger()), setLoopStatus });
    await user.click(await screen.findByRole('button', { name: 'Concluir o loop' }));
    const dialog = screen.getByRole('dialog', { name: 'Concluir o loop' });
    expect(dialog).toHaveTextContent('Dar epic-9 — Supplier form como concluído?');
    expect(dialog).toHaveTextContent('Este loop ainda tem 4 itens abertos. Eles ficam como estão.');
    expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'Concluir' }));
    expect(setLoopStatus).toHaveBeenCalledWith({
      projectId: 'p1',
      scope: 'epic-9',
      status: 'done',
    });
    expect(await screen.findByRole('button', { name: 'Reabrir o loop' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Concluir o loop' })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a loop with everything closed is concluded without the warning about open items', async () => {
    const allDone = ledger({
      ready: [],
      stuck: {},
      items: ledger().items.map((item) => ({ ...item, state: 'done', badDeps: [] })),
    });
    const { user } = renderLoop({ loop: () => Promise.resolve(allDone) });
    await user.click(await screen.findByRole('button', { name: 'Concluir o loop' }));
    expect(screen.getByRole('dialog', { name: 'Concluir o loop' })).not.toHaveTextContent(
      /itens? abertos?/,
    );
  });

  it('a finished loop is reopened as paused, without asking', async () => {
    const setLoopStatus = vi.fn<ApiClient['setLoopStatus']>().mockResolvedValue(ledger());
    const { user } = renderLoop({
      loop: () => Promise.resolve(ledger({ status: 'DONE' })),
      setLoopStatus,
    });
    await user.click(await screen.findByRole('button', { name: 'Reabrir o loop' }));
    expect(setLoopStatus).toHaveBeenCalledWith({
      projectId: 'p1',
      scope: 'epic-9',
      status: 'paused',
    });
    expect(await screen.findByRole('button', { name: 'Concluir o loop' })).toBeVisible();
  });

  it('a loop page offers no request to an agent', async () => {
    renderLoop({ loop: () => Promise.resolve(ledger()) });
    await screen.findByRole('button', { name: 'Concluir o loop' });
    expect(screen.queryByRole('button', { name: 'Tocar este loop com o agente' })).toBeNull();
  });
});
