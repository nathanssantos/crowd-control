import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { agentSpawned, toolFinished, toolStarted, transcriptOf } from '../../testing/events.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { AgentHandback } from './AgentHandback.tsx';
import { SessionPanel } from './SessionPanel.tsx';

const REPORT = [
  '## Verdict: **failed**',
  '',
  'Two defects block the change.',
  '',
  '- The total ignores the discount.',
  '- The retry sends the order twice.',
  '',
  'Fix both and run the tests again.',
].join('\n');

function stubClipboard(writeText: (text: string) => Promise<void>) {
  vi.stubGlobal('navigator', { clipboard: { writeText } });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('what an agent handed back', () => {
  it('a report shows its beginning as formatted text, without the marks of the format', () => {
    const { container } = renderWithPanel(
      <AgentHandback agent={{ report: REPORT, summary: 'Failed.' }} label="checker" />,
    );
    expect(container).toHaveTextContent('Verdict: failed');
    expect(container).toHaveTextContent('The total ignores the discount.');
    expect(container).not.toHaveTextContent('##');
    expect(container).not.toHaveTextContent('**');
  });

  it('the beginning of a report adds no list to the list of agents', () => {
    renderWithPanel(
      <AgentHandback agent={{ report: REPORT, summary: 'Failed.' }} label="checker" />,
    );
    expect(screen.queryByRole('listitem')).toBeNull();
  });

  it('the whole report opens in a dialog named after the agent', async () => {
    renderWithPanel(
      <AgentHandback agent={{ report: REPORT, summary: 'Failed.' }} label="checker" />,
    );
    await userEvent.setup().click(screen.getByRole('button', { name: 'Ver o relatório' }));
    const dialog = screen.getByRole('dialog', { name: 'Relatório de checker' });
    expect(dialog).toHaveTextContent('Fix both and run the tests again.');
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(2);
  });

  it('closing the report gives the focus back to the button that opened it', async () => {
    renderWithPanel(
      <AgentHandback agent={{ report: REPORT, summary: 'Failed.' }} label="checker" />,
    );
    const user = userEvent.setup();
    const open = screen.getByRole('button', { name: 'Ver o relatório' });
    await user.click(open);
    await user.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(open).toHaveFocus();
  });

  it('copying writes the report as it was written, inside the click', () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(
      () => new Promise<void>(() => undefined),
    );
    stubClipboard(writeText);
    renderWithPanel(
      <AgentHandback agent={{ report: REPORT, summary: 'Failed.' }} label="checker" />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Ver o relatório' }));
    fireEvent.click(screen.getByRole('button', { name: 'Copiar' }));
    expect(writeText).toHaveBeenCalledWith(REPORT);
  });

  it('a copy that worked says so', async () => {
    stubClipboard(() => Promise.resolve());
    renderWithPanel(
      <AgentHandback agent={{ report: REPORT, summary: 'Failed.' }} label="checker" />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Ver o relatório' }));
    fireEvent.click(screen.getByRole('button', { name: 'Copiar' }));
    expect(await screen.findByText('Relatório copiado.')).toBeInTheDocument();
  });

  it('a copy the browser refused says how to copy by hand', async () => {
    stubClipboard(() => Promise.reject(new Error('refused')));
    renderWithPanel(
      <AgentHandback agent={{ report: REPORT, summary: 'Failed.' }} label="checker" />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Ver o relatório' }));
    fireEvent.click(screen.getByRole('button', { name: 'Copiar' }));
    expect(
      await screen.findByText('Não deu para copiar. Selecione o texto e copie.'),
    ).toBeInTheDocument();
  });

  it('a summary alone is shown without a report to open', () => {
    const { container } = renderWithPanel(
      <AgentHandback agent={{ report: null, summary: 'All closed.' }} label="checker" />,
    );
    expect(container).toHaveTextContent('All closed.');
    expect(screen.queryByRole('button', { name: 'Ver o relatório' })).toBeNull();
  });

  it('neither a report nor a summary shows nothing', () => {
    const { container } = renderWithPanel(
      <AgentHandback agent={{ report: null, summary: null }} label="checker" />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe('agents tab', () => {
  it('lists first who still runs, and the report of who finished', () => {
    const transcript = transcriptOf([
      toolStarted('ta', 'Agent', {}),
      agentSpawned('first', 'ta'),
      toolStarted('tb', 'Agent', {}),
      agentSpawned('second', 'tb'),
      toolStarted('handback', 'SubagentHandback', { message: REPORT }, 'ta'),
      {
        type: 'agent.finished',
        payload: { sessionId: 's1', agentId: 'first', status: 'completed', summary: 'Failed.' },
      },
      toolFinished('ta', 'Failed.'),
    ]);
    renderWithPanel(<SessionPanel transcript={transcript} tab="agents" onTabChange={vi.fn()} />);
    const [running, finished] = within(screen.getByRole('tabpanel')).getAllByRole('listitem');
    expect(running).toHaveTextContent('work of second');
    expect(finished).toHaveTextContent('work of first');
    expect(finished).toHaveTextContent('Verdict: failed');
    expect(
      within(screen.getByRole('tabpanel')).getAllByRole('button', { name: 'Ver o relatório' }),
    ).toHaveLength(1);
  });

  it('the focus stays on the same agent when the order of the list changes', () => {
    const started = [
      toolStarted('ta', 'Agent', {}),
      agentSpawned('first', 'ta'),
      toolStarted('handback', 'SubagentHandback', { message: REPORT }, 'ta'),
      toolStarted('tb', 'Agent', {}),
      agentSpawned('second', 'tb'),
    ];
    const firstFinished = [
      ...started,
      {
        type: 'agent.finished' as const,
        payload: {
          sessionId: 's1',
          agentId: 'first',
          status: 'completed' as const,
          summary: 'Failed.',
        },
      },
    ];
    function PanelThatFinishesTheFirst() {
      const [events, setEvents] = useState<Parameters<typeof transcriptOf>[0]>(started);
      return (
        <>
          <button
            type="button"
            onClick={() => {
              setEvents(firstFinished);
            }}
          >
            finish the first
          </button>
          <SessionPanel transcript={transcriptOf(events)} tab="agents" onTabChange={vi.fn()} />
        </>
      );
    }
    renderWithPanel(<PanelThatFinishesTheFirst />);
    const report = screen.getByRole('button', { name: 'Ver o relatório' });
    report.focus();
    const before = within(screen.getByRole('tabpanel')).getAllByRole('listitem');
    expect(before[0]).toHaveTextContent('work of first');
    fireEvent.click(screen.getByRole('button', { name: 'finish the first' }));
    const after = within(screen.getByRole('tabpanel')).getAllByRole('listitem');
    expect(after[0]).toHaveTextContent('work of second');
    expect(report).toBeInTheDocument();
    expect(report).toHaveFocus();
  });
});
