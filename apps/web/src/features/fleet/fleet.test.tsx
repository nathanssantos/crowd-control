import { emptyWorkspace } from '@crowd-control/core';
import type { DomainEvent, HeavyWork, TerminalSession } from '@crowd-control/protocol';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import type { FleetClient } from '../../api/fleetClient.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { fakeClient, fakeFleetClient } from '../../testing/fakeClient.ts';
import { envelopes, FIXTURE_TIME, shopStarted } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { MachineLimitSetting } from './MachineLimitSetting.tsx';
import { MachineNow } from './MachineNow.tsx';
import { ProjectsOverview } from './ProjectsOverview.tsx';
import { SessionNotices } from './SessionNotices.tsx';

const noHeavyWork: FleetClient['heavyWork'] = () =>
  Promise.resolve({ commands: [], problem: null });

function render(
  ui: React.ReactNode,
  events: DomainEvent[],
  fleet: Partial<FleetClient> = {},
  client: Partial<ApiClient> = {},
) {
  const store = createPanelStore();
  store.getState().seedWorkspace(emptyWorkspace());
  for (const event of envelopes(events)) store.getState().applyEvent(event);
  renderWithPanel(ui, {
    store,
    client: fakeClient({
      fleet: fakeFleetClient({ heavyWork: noHeavyWork, ...fleet }),
      ...client,
    }),
  });
  return { store, user: userEvent.setup() };
}

const stockRegistered: DomainEvent = {
  type: 'project.registered',
  payload: {
    project: { id: 'p2', name: 'Stock', path: '/repos/stock', createdAt: FIXTURE_TIME },
  },
};

function session(sessionId: string, projectId: string, title: string): DomainEvent {
  return {
    type: 'session.started',
    payload: { sessionId, projectId, title, main: false, startedAt: FIXTURE_TIME },
  };
}

function state(
  sessionId: string,
  value: 'working' | 'waiting' | 'failed' | 'stopped',
): DomainEvent {
  return { type: 'session.state_changed', payload: { sessionId, state: value } };
}

function terminal(overrides: Partial<TerminalSession> = {}): DomainEvent {
  return {
    type: 'terminal.session_seen',
    payload: {
      session: {
        id: 't1',
        projectId: 'p1',
        directory: '/repos/shop',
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

function heavy(toolUseId: string, overrides: Partial<HeavyWork> = {}): HeavyWork {
  return {
    toolUseId,
    sessionId: 's1',
    projectId: 'p1',
    agentId: null,
    label: 'Gate',
    command: 'yarn ci',
    resources: ['machine'],
    ...overrides,
  };
}

function inLine(id: string, text: string, sessionId = 's1'): DomainEvent {
  return {
    type: 'request.created',
    payload: {
      request: {
        id,
        projectId: 'p1',
        sessionId,
        text,
        attachments: [],
        createdAt: FIXTURE_TIME,
      },
      inLine: { messageId: `message-${id}`, priority: 'next' },
    },
  };
}

function limited(maxAgentsAtOnce: number): DomainEvent {
  return {
    type: 'workspace.settings_changed',
    payload: { settings: { ...emptyWorkspace().settings, maxAgentsAtOnce } },
  };
}

describe('every project at a glance', () => {
  const busy: DomainEvent[] = [
    stockRegistered,
    ...shopStarted,
    session('s2', 'p1', 'Second'),
    session('s3', 'p1', 'Third'),
    session('s4', 'p1', 'Labels'),
    state('s1', 'working'),
    state('s2', 'waiting'),
    state('s3', 'failed'),
    state('s4', 'stopped'),
    terminal(),
    terminal({
      id: 't2',
      state: 'waiting',
      waiting: {
        kind: 'question',
        toolName: 'AskUserQuestion',
        text: 'Which?',
        options: [],
        since: FIXTURE_TIME,
      },
    }),
  ];

  async function rows() {
    return within(await screen.findByRole('region', { name: 'Todos os projetos' }));
  }

  it('says what runs, waits, failed, stopped and is open in a terminal, project by project', async () => {
    render(<ProjectsOverview />, busy);
    const overview = await rows();
    const [shop, stock] = overview
      .getAllByRole('listitem')
      .filter((item) => item.textContent.includes('nesta semana'));
    for (const words of [
      '1 trabalhando',
      '2 esperam você',
      '1 falhou',
      '1 parada',
      '2 no terminal',
      '1 agente',
    ]) {
      expect(within(shop!).getByText(words)).toBeInTheDocument();
    }
    expect(within(stock!).getByText('Nada rodando')).toBeInTheDocument();
  });

  it('adds the agents of every project, against the limit when there is one', async () => {
    render(<ProjectsOverview />, [...busy, limited(6)]);
    expect((await rows()).getByText('1 de 6 agentes rodando')).toBeInTheDocument();
  });

  it('the project leads to its agent', async () => {
    render(<ProjectsOverview />, busy);
    expect((await rows()).getByRole('link', { name: 'Shop' })).toHaveAttribute(
      'href',
      '/sessions/s1',
    );
  });

  it('a stopped session is resumed once, however many times the button is pressed', async () => {
    const resumeSession = vi
      .fn<FleetClient['resumeSession']>()
      .mockReturnValue(new Promise(() => undefined));
    render(<ProjectsOverview />, busy, { resumeSession });
    const button = (await rows()).getByRole('button', { name: 'Retomar Labels' });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => {
      expect(resumeSession).toHaveBeenCalledTimes(1);
    });
    expect(resumeSession).toHaveBeenCalledWith('s4');
  });

  it('a session that could not be resumed says why', async () => {
    const { user } = render(<ProjectsOverview />, busy, {
      resumeSession: () => Promise.reject(new ApiError(400, 'refused', 'the folder is gone')),
    });
    await user.click((await rows()).getByRole('button', { name: 'Retomar Labels' }));
    expect(await screen.findByText('Não deu para retomar a sessão.')).toBeInTheDocument();
    expect(screen.getByText('the folder is gone')).toBeInTheDocument();
  });

  it('says when the file of a project could not be read', async () => {
    render(<ProjectsOverview />, busy, {
      heavyWork: (projectId) =>
        Promise.resolve({ commands: [], problem: projectId === 'p1' ? 'bad json' : null }),
    });
    expect(
      await screen.findByText(/Shop: o arquivo \.claude\/crowd-control\.json não pôde ser lido/),
    ).toBeInTheDocument();
  });

  it('is not there before the first project', async () => {
    render(<ProjectsOverview />, []);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(screen.queryByRole('region', { name: 'Todos os projetos' })).not.toBeInTheDocument();
  });
});

describe('what the machine does now', () => {
  it('shows who holds what and who waits for whom', () => {
    render(<MachineNow />, [
      stockRegistered,
      ...shopStarted,
      { type: 'heavy.started', payload: heavy('a', { projectId: 'p2', label: 'Server gate' }) },
      { type: 'heavy.queued', payload: heavy('b') },
    ]);
    const [running, waiting] = within(
      screen.getByRole('list', { name: 'Trabalho pesado' }),
    ).getAllByRole('listitem');
    expect(within(running!).getByText('Rodando')).toBeInTheDocument();
    expect(within(running!).getByText('usa a máquina inteira')).toBeInTheDocument();
    expect(within(waiting!).getByText('Na fila')).toBeInTheDocument();
    expect(within(waiting!).getByText('espera Server gate (Stock)')).toBeInTheDocument();
  });

  it('shows the requests in line, and takes one out', async () => {
    const leaveLine = vi.fn<FleetClient['leaveLine']>().mockResolvedValue(undefined);
    const { user } = render(
      <MachineNow />,
      [...shopStarted, limited(1), state('s1', 'working'), inLine('r1', 'Count the stock')],
      { leaveLine },
    );
    const list = screen.getByRole('list', { name: 'Pedidos na fila' });
    expect(within(list).getByText('Count the stock')).toBeInTheDocument();
    expect(screen.getByText(/1 de 1 agente rodando/)).toBeInTheDocument();
    await user.click(within(list).getByRole('button', { name: 'Tirar da fila: Count the stock' }));
    expect(leaveLine).toHaveBeenCalledWith('r1');
  });

  it('is not there when nothing is heavy and nobody waits', () => {
    render(<MachineNow />, shopStarted);
    expect(screen.queryByText('Agora na máquina')).not.toBeInTheDocument();
  });
});

describe('what a session says above its message box', () => {
  function notices(events: DomainEvent[], fleet: Partial<FleetClient> = {}) {
    const store = createPanelStore();
    store.getState().seedWorkspace(emptyWorkspace());
    for (const event of envelopes([...shopStarted, ...events])) store.getState().applyEvent(event);
    const summary = store.getState().workspace.sessions.s1!;
    renderWithPanel(<SessionNotices session={summary} />, {
      store,
      client: fakeClient({ fleet: fakeFleetClient(fleet) }),
    });
  }

  it.each([
    ['stopped', /parou no meio do trabalho/],
    ['failed', /parou com erro/],
  ] as const)('a %s session offers to resume', async (value, text) => {
    const resumeSession = vi
      .fn<FleetClient['resumeSession']>()
      .mockResolvedValue({ requestId: 'r1', sessionId: 's1' });
    notices([state('s1', value)], { resumeSession });
    expect(screen.getByText(text)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retomar Shop' }));
    expect(resumeSession).toHaveBeenCalledWith('s1');
  });

  it('a request in line says why it waits, and does not offer to resume at the same time', () => {
    notices([limited(1), state('s1', 'stopped'), inLine('r1', 'Go')]);
    expect(screen.getByText('Na fila da máquina')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retomar Shop' })).not.toBeInTheDocument();
  });

  it('a held command names who holds the machine', () => {
    notices([
      state('s1', 'working'),
      stockRegistered,
      { type: 'heavy.started', payload: heavy('a', { projectId: 'p2', label: 'Server gate' }) },
      { type: 'heavy.queued', payload: heavy('b') },
    ]);
    expect(screen.getByText('Gate espera a vez na máquina.')).toBeInTheDocument();
    expect(screen.getByText(/Server gate \(Stock\)/)).toBeInTheDocument();
  });

  it('a session that works says nothing', () => {
    notices([state('s1', 'working')]);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});

describe('the limit of agents, in the settings', () => {
  it('shows no limit out of the box', () => {
    render(<MachineLimitSetting />, shopStarted);
    expect(
      screen.getByRole('combobox', { name: 'Agentes ao mesmo tempo, somando todos os projetos' }),
    ).toHaveTextContent('sem limite');
  });

  it('a limit that is not one of the offered is shown as it is', () => {
    render(<MachineLimitSetting />, [...shopStarted, limited(7)]);
    expect(screen.getByRole('combobox')).toHaveTextContent('7 agentes');
  });

  it('a limit that could not be saved says so', async () => {
    const { user } = render(
      <MachineLimitSetting />,
      shopStarted,
      {},
      { updateSettings: () => Promise.reject(new ApiError(400, 'refused', 'no')) },
    );
    await user.click(screen.getByRole('combobox'));
    await user.click(await screen.findByRole('option', { name: '4 agentes' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('choosing one saves it, and choosing none removes it', async () => {
    const updateSettings = vi
      .fn<ApiClient['updateSettings']>()
      .mockResolvedValue(emptyWorkspace().settings);
    const { user } = render(
      <MachineLimitSetting />,
      [...shopStarted, limited(4)],
      {},
      {
        updateSettings,
      },
    );
    await user.click(screen.getByRole('combobox'));
    await user.click(await screen.findByRole('option', { name: '2 agentes' }));
    await waitFor(() => {
      expect(updateSettings).toHaveBeenLastCalledWith({ maxAgentsAtOnce: 2 });
    });
    await user.click(screen.getByRole('combobox'));
    await user.click(await screen.findByRole('option', { name: 'sem limite' }));
    await waitFor(() => {
      expect(updateSettings).toHaveBeenLastCalledWith({ maxAgentsAtOnce: null });
    });
  });
});
