import { type DomainEvent, type FinishedLoop, HAND_OVER_TOOL } from '@crowd-control/protocol';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { agentSpawned, toolFinished, toolStarted, transcriptOf } from '../../testing/events.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { Conversation } from './Conversation.tsx';
import { SessionPanel } from './SessionPanel.tsx';

function handedOver(toolUseId: string, input: Record<string, unknown>): DomainEvent[] {
  return [toolStarted(toolUseId, HAND_OVER_TOOL, input), toolFinished(toolUseId, 'delivered')];
}

const REPORT_FILE = {
  title: 'Review report',
  path: '/repos/shop/out/report.md',
  note: 'What each reviewer found.',
};

function renderConversation(...events: DomainEvent[]) {
  renderWithPanel(<Conversation transcript={transcriptOf(events)} />);
  return screen.getByRole('region', { name: 'Conversa' });
}

describe('what the agent delivers, in the conversation', () => {
  it('a file handed over shows its kind, its name, the note and a link the panel serves', () => {
    const conversation = renderConversation(...handedOver('t1', REPORT_FILE));
    const card = within(conversation).getByRole('group', { name: 'Entregável: Review report' });
    expect(card).toHaveTextContent('Arquivo');
    expect(within(card).getByText('report.md')).toBeVisible();
    expect(within(card).getByText(', /repos/shop/out/report.md')).toHaveClass('sr-only');
    expect(card).toHaveTextContent('What each reviewer found.');
    const link = within(card).getByRole('link', { name: /^Abrir Review report/ });
    expect(link).toHaveAttribute('href', '/api/deliverables/t1');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('a page handed over by its address links to it', () => {
    const conversation = renderConversation(
      ...handedOver('t1', { title: 'Review page', url: 'https://pages.test/review' }),
    );
    const card = within(conversation).getByRole('group', { name: 'Entregável: Review page' });
    expect(within(card).getByText('Página')).toBeVisible();
    expect(within(card).getByRole('link', { name: /^Abrir Review page/ })).toHaveAttribute(
      'href',
      'https://pages.test/review',
    );
  });

  it('a review the agent opened is named by its kind and links by its address', () => {
    const conversation = renderConversation(
      toolStarted('t1', 'Bash', { command: 'gh pr create --fill' }),
      toolFinished('t1', 'https://example.test/shop/pull/12'),
    );
    const card = within(conversation).getByRole('group', { name: 'Entregável: Revisão' });
    expect(
      within(card).getByRole('link', { name: /^Abrir https:\/\/example\.test\/shop\/pull\/12/ }),
    ).toHaveAttribute('href', 'https://example.test/shop/pull/12');
  });

  it('the same file delivered again says that it was updated', () => {
    const conversation = renderConversation(
      ...handedOver('t1', REPORT_FILE),
      ...handedOver('t2', { ...REPORT_FILE, note: 'With the second reviewer.' }),
    );
    const cards = within(conversation).getAllByRole('group', {
      name: 'Entregável: Review report',
    });
    expect(cards).toHaveLength(2);
    expect(cards[0]).not.toHaveTextContent('atualizado');
    expect(cards[1]).toHaveTextContent('Arquivo atualizado');
    expect(cards[1]).toHaveTextContent('With the second reviewer.');
  });

  it('the whole path of a file is on its name, and only the main agent needs no mention', async () => {
    const conversation = renderConversation(...handedOver('t1', REPORT_FILE));
    const card = within(conversation).getByRole('group', { name: 'Entregável: Review report' });
    expect(card).not.toHaveTextContent('subagente');
    await userEvent.setup().hover(within(card).getByText('report.md'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('/repos/shop/out/report.md');
  });

  it('what a subagent delivered is at the top of the conversation and says so', () => {
    const conversation = renderConversation(
      toolStarted('agent', 'Agent', { description: 'Review it' }),
      agentSpawned('ag1', 'agent'),
      toolStarted('t1', HAND_OVER_TOOL, REPORT_FILE, 'agent'),
      toolFinished('t1', 'delivered'),
    );
    const card = within(conversation).getByRole('group', { name: 'Entregável: Review report' });
    expect(card).toBeVisible();
    expect(card).toHaveTextContent('entregue por um subagente');
    expect(within(card).getAllByRole('link')).toHaveLength(1);
  });

  it.each([
    ['page', 'Página', 'Página atualizada'],
    ['review', 'Revisão', 'Revisão atualizada'],
    ['document', 'Documento', 'Documento atualizado'],
  ])('a %s is named by its word, and by another one when it comes again', (kind, word, again) => {
    const thing = { kind, title: 'It', url: 'https://example.test/it' };
    const conversation = renderConversation(...handedOver('t1', thing), ...handedOver('t2', thing));
    const cards = within(conversation).getAllByRole('group', { name: 'Entregável: It' });
    expect(cards.map((card) => within(card).getAllByText(/./)[0]?.textContent)).toEqual([
      word,
      again,
    ]);
  });

  it('an address that is neither on the web nor served by the panel is shown as text', () => {
    const conversation = renderConversation(
      toolStarted('t1', 'Artifact', { file_path: 'report.html' }),
      toolFinished('t1', 'published', {
        structured: { url: 'javascript:alert(1)', title: 'Report' },
      }),
    );
    const card = within(conversation).getByRole('group', { name: 'Entregável: Report' });
    expect(within(card).queryByRole('link')).toBeNull();
    expect(card).toHaveTextContent('javascript:alert(1)');
    expect(card).toHaveTextContent('Endereço fora do padrão. Copie com cuidado.');
  });

  it('a file handed over is listed in the deliverables tab with its kind, name and note', () => {
    renderWithPanel(
      <SessionPanel
        transcript={transcriptOf(handedOver('t1', REPORT_FILE))}
        tab="deliverables"
        onTabChange={vi.fn()}
      />,
    );
    const [listed] = within(screen.getByRole('tabpanel')).getAllByRole('listitem');
    expect(listed).toHaveTextContent('Arquivo');
    expect(listed).toHaveTextContent('Review report');
    expect(listed).toHaveTextContent('report.md');
    expect(listed).toHaveTextContent('What each reviewer found.');
    expect(listed).not.toHaveTextContent('atualizado');
  });

  it('a file delivered again is listed once, with the time it was updated', () => {
    renderWithPanel(
      <SessionPanel
        transcript={transcriptOf([
          ...handedOver('t1', REPORT_FILE),
          ...handedOver('t2', REPORT_FILE),
        ])}
        tab="deliverables"
        onTabChange={vi.fn()}
      />,
    );
    const listed = within(screen.getByRole('tabpanel')).getAllByRole('listitem');
    expect(listed).toHaveLength(1);
    expect(listed[0]).toHaveTextContent(/atualizado às \d{2}:\d{2}/);
  });
});

describe('loop that finished in the session', () => {
  const FINISHED: FinishedLoop = {
    projectId: 'p1',
    scope: 'to-finish',
    title: 'to-finish — Loop about to finish',
    reportUrl: 'https://example.test/reports/to-finish',
    counts: { done: 2, open: 0, inProgress: 0, blocked: 0, dropped: 1 },
    startedAt: '2026-11-20T12:00:00.000Z',
    endedAt: '2026-11-25T12:00:00.000Z',
  };

  function renderFinished(loop: FinishedLoop) {
    const conversation = renderConversation({
      type: 'loop.finished',
      payload: { sessionId: 's1', loop },
    });
    return within(conversation).getByRole('group', {
      name: `Loop concluído: ${loop.title}`,
    });
  }

  it('shows a card with what was done, what was dropped and where the report is', () => {
    const card = renderFinished(FINISHED);
    expect(card).toHaveTextContent('2 itens concluídos');
    expect(card).toHaveTextContent('1 descartado');
    expect(card).not.toHaveTextContent('em aberto');
    const report = within(card).getByRole('link', { name: /^Abrir o relatório/ });
    expect(report).toHaveAttribute('href', 'https://example.test/reports/to-finish');
    expect(report).toHaveAttribute('target', '_blank');
    expect(report).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('links to the loop inside the panel', () => {
    const card = renderFinished(FINISHED);
    expect(within(card).getByRole('link', { name: 'Ver o loop' })).toHaveAttribute(
      'href',
      '/projects/p1/loops/to-finish',
    );
  });

  it('one item done reads in the singular, and nothing dropped is not mentioned', () => {
    const card = renderFinished({
      ...FINISHED,
      counts: { ...FINISHED.counts, done: 1, dropped: 0 },
    });
    expect(card).toHaveTextContent('1 item concluído');
    expect(card).not.toHaveTextContent('descartado');
  });

  it('what was left is counted together, and the time it took is said', () => {
    const card = renderFinished({
      ...FINISHED,
      counts: { done: 2, open: 1, inProgress: 2, blocked: 1, dropped: 2 },
      startedAt: '2026-11-25T09:00:00.000Z',
      endedAt: '2026-11-25T12:30:00.000Z',
    });
    expect(
      within(card).getByText('2 itens concluídos · 2 descartados · 4 em aberto · levou 3 h 30 min'),
    ).toBeVisible();
  });

  it.each([
    ['no start', { startedAt: null }],
    ['no end', { endedAt: null }],
    ['an end before the start', { endedAt: '2026-11-01T12:00:00.000Z' }],
  ])('a loop with %s says no time', (_case, dates) => {
    expect(renderFinished({ ...FINISHED, ...dates })).not.toHaveTextContent('levou');
  });

  it('a loop without report says that it is not published yet, and the link comes with it', () => {
    const finishing = (reportUrl: string | null): DomainEvent => ({
      type: 'loop.finished',
      payload: { sessionId: 's1', loop: { ...FINISHED, reportUrl } },
    });
    const conversation = renderConversation(finishing(null));
    expect(conversation).toHaveTextContent('Relatório ainda não publicado');
    expect(within(conversation).queryByRole('link', { name: /^Abrir o relatório/ })).toBeNull();
    cleanup();
    const updated = renderConversation(finishing(null), finishing(FINISHED.reportUrl));
    expect(within(updated).getAllByRole('group')).toHaveLength(1);
    expect(updated).not.toHaveTextContent('Relatório ainda não publicado');
    expect(within(updated).getByRole('link', { name: /^Abrir o relatório/ })).toBeInTheDocument();
  });

  it('a report that is not a web address is not offered', () => {
    const card = renderFinished({ ...FINISHED, reportUrl: 'javascript:alert(1)' });
    expect(within(card).queryByRole('link', { name: /^Abrir o relatório/ })).toBeNull();
    expect(card).not.toHaveTextContent('Relatório ainda não publicado');
    expect(within(card).getByRole('link', { name: 'Ver o loop' })).toBeInTheDocument();
  });
});
