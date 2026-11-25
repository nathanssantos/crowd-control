import { emptyWorkspace } from '@crowd-control/core';
import type { DomainEvent, TerminalSession } from '@crowd-control/protocol';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/errors.ts';
import type { FleetClient } from '../../api/fleetClient.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { fakeClient, fakeFleetClient } from '../../testing/fakeClient.ts';
import { envelopes, FIXTURE_TIME, shopStarted } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { shellActionsOfTheTest } from '../../testing/shellActions.ts';
import { AttentionInbox } from '../attention/AttentionInbox.tsx';
import { HomePage } from '../home/HomePage.tsx';
import { ShellActionsContext } from '../shell/shellActions.ts';
import { TerminalNav } from './TerminalNav.tsx';
import { TerminalPage } from './TerminalPage.tsx';
import { TerminalWaits } from './TerminalWaits.tsx';

function seen(overrides: Partial<TerminalSession> = {}): DomainEvent {
  return {
    type: 'terminal.session_seen',
    payload: {
      session: {
        id: 't1',
        projectId: 'p1',
        directory: '/repos/shop-fix',
        title: 'Discount',
        state: 'working',
        waiting: null,
        agents: [],
        startedAt: FIXTURE_TIME,
        lastActivityAt: FIXTURE_TIME,
        ...overrides,
      },
    },
  };
}

const asking = seen({
  state: 'waiting',
  waiting: {
    kind: 'question',
    toolName: 'AskUserQuestion',
    text: 'Does it apply to shipping?',
    options: ['Yes', 'Only to products'],
    since: FIXTURE_TIME,
  },
});

function storeAfter(events: DomainEvent[]) {
  const store = createPanelStore();
  store.getState().seedWorkspace(emptyWorkspace());
  for (const event of envelopes([...shopStarted, ...events])) store.getState().applyEvent(event);
  return store;
}

describe('a terminal session that waits for the person', () => {
  it('shows the question and its options with nothing that could answer it', () => {
    renderWithPanel(<TerminalWaits />, { store: storeAfter([asking]) });
    expect(screen.getByText('Does it apply to shipping?')).toBeInTheDocument();
    expect(screen.getByText('Only to products')).toBeInTheDocument();
    expect(screen.getByText('Responda no terminal')).toBeInTheDocument();
    for (const role of ['button', 'radio', 'checkbox', 'textbox'] as const) {
      expect(screen.queryByRole(role)).not.toBeInTheDocument();
    }
    expect(screen.getByRole('link', { name: 'Ver a conversa' })).toHaveAttribute(
      'href',
      '/terminals/t1',
    );
  });

  it('counts in what waits, in the inbox of the header', async () => {
    renderWithPanel(
      <ShellActionsContext value={shellActionsOfTheTest()}>
        <AttentionInbox />
      </ShellActionsContext>,
      { store: storeAfter([asking]) },
    );
    await userEvent.click(screen.getByRole('button', { name: /1 pendência espera você/ }));
    expect(await screen.findByText('Does it apply to shipping?')).toBeInTheDocument();
  });

  it('one that works is not in what waits', () => {
    renderWithPanel(<TerminalWaits />, { store: storeAfter([seen()]) });
    expect(screen.queryByText('No terminal')).not.toBeInTheDocument();
  });
});

describe('terminal sessions on the home page', () => {
  it('appear in the group of their project, also when the project has no session of the panel', () => {
    const store = createPanelStore();
    store.getState().seedWorkspace(emptyWorkspace());
    const [registered] = shopStarted;
    for (const event of envelopes([registered!, seen()])) store.getState().applyEvent(event);
    renderWithPanel(
      <ShellActionsContext value={shellActionsOfTheTest()}>
        <HomePage />
      </ShellActionsContext>,
      {
        store,
        client: fakeClient({
          work: () => Promise.resolve({ available: false, snapshot: null }),
          fleet: fakeFleetClient({
            heavyWork: () => Promise.resolve({ commands: [], problem: null }),
          }),
        }),
      },
    );
    const row = within(screen.getByRole('region', { name: 'Sessões' })).getByRole('link', {
      name: /Discount/,
    });
    expect(row).toHaveAttribute('href', '/terminals/t1');
    expect(row).toHaveTextContent('Só leitura');
    expect(row).toHaveTextContent('Trabalhando');
  });
});

describe('terminal sessions in the tree', () => {
  function nav(events: DomainEvent[]) {
    renderWithPanel(
      <TerminalNav projectId="p1" projectName="Shop" onNavigate={() => undefined} />,
      { store: storeAfter(events) },
    );
  }

  it('each one says its title and its state', () => {
    nav([seen()]);
    const link = screen.getByRole('link', { name: /Discount/ });
    expect(link).toHaveAttribute('href', '/terminals/t1');
    expect(link).toHaveAccessibleName(/Trabalhando/);
  });

  it('many of them do not push the projects away', () => {
    nav(['a', 'b', 'c', 'd', 'e'].map((id) => seen({ id, title: `Session ${id}` })));
    expect(screen.getAllByRole('link', { name: /Session/ })).toHaveLength(3);
    expect(screen.getByRole('link', { name: 'mais 2 no terminal' })).toBeInTheDocument();
  });

  it('a project with none shows nothing', () => {
    nav([]);
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('one without a title is still named', () => {
    nav([seen({ title: null })]);
    expect(screen.getByRole('link', { name: /Sessão do terminal/ })).toBeInTheDocument();
  });
});

describe('the page of a terminal session', () => {
  function page(events: DomainEvent[], terminalEvents: FleetClient['terminalEvents']) {
    const store = storeAfter(events);
    renderWithPanel(<TerminalPage />, {
      store,
      client: fakeClient({ fleet: fakeFleetClient({ terminalEvents }) }),
      path: '/terminals/t1',
      routePattern: '/terminals/:terminalId',
    });
    return store;
  }

  const said =
    (text: string): FleetClient['terminalEvents'] =>
    () =>
      Promise.resolve(
        envelopes([
          {
            type: 'message.assistant',
            payload: {
              sessionId: 't1',
              messageId: 'm1',
              agentToolUseId: null,
              kind: 'text',
              text,
            },
          },
        ]),
      );

  it('shows the conversation and where it runs, with nothing to write in', async () => {
    page([seen()], said('I read the cart.'));
    expect(await screen.findByText('I read the cart.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Discount' })).toBeInTheDocument();
    expect(screen.getByText('/repos/shop-fix')).toBeInTheDocument();
    expect(screen.getByText(/roda no seu terminal/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('shows what it asks, and that the answer goes in the terminal', async () => {
    page([asking], said('I read the cart.'));
    await screen.findByText('I read the cart.');
    const question = screen.getByRole('region', { name: 'Pergunta no terminal' });
    expect(within(question).getByText('Does it apply to shipping?')).toBeInTheDocument();
    expect(within(question).getByText('Responda no terminal.')).toBeInTheDocument();
    expect(within(question).queryByRole('button')).not.toBeInTheDocument();
  });

  it('reads the conversation again when the terminal moves on', async () => {
    const terminalEvents = vi.fn<FleetClient['terminalEvents']>().mockResolvedValue([]);
    const store = page([seen()], terminalEvents);
    await waitFor(() => {
      expect(terminalEvents).toHaveBeenCalledTimes(1);
    });
    const [moved] = envelopes([seen({ lastActivityAt: '2026-11-25T12:30:00.000Z' })], 50);
    store.getState().applyEvent(moved!);
    await waitFor(() => {
      expect(terminalEvents).toHaveBeenCalledTimes(2);
    });
  });

  it('a conversation that could not be read offers another try', async () => {
    page([seen()], () => Promise.reject(new ApiError(500, 'failed', 'no file')));
    expect(await screen.findByText('Não deu para ler a conversa.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });

  it('a session that closed says so', () => {
    page([], said('never read'));
    expect(screen.getByText('Esta sessão não está mais aberta no terminal')).toBeInTheDocument();
  });
});
