import { type DomainEvent, type FinishedLoop, HAND_OVER_TOOL } from '@crowd-control/protocol';
import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { toolFinished, toolStarted, transcriptOf } from '../../testing/events.ts';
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
    expect(card).toHaveTextContent('report.md');
    expect(card).not.toHaveTextContent('/repos/shop/out');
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
    expect(card).toHaveTextContent('Página publicada');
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
    expect(within(card).getByRole('link', { name: /shop\/pull\/12/ })).toHaveAttribute(
      'href',
      'https://example.test/shop/pull/12',
    );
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
    expect(cards[1]).toHaveTextContent('atualizado');
    expect(cards[1]).toHaveTextContent('With the second reviewer.');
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

  it.each([
    ['none', null],
    ['one that is not a web address', 'javascript:alert(1)'],
  ])('a loop with %s as report offers no report link', (_case, reportUrl) => {
    const card = renderFinished({ ...FINISHED, reportUrl });
    expect(within(card).queryByRole('link', { name: /^Abrir o relatório/ })).toBeNull();
    expect(within(card).getByRole('link', { name: 'Ver o loop' })).toBeInTheDocument();
  });
});
