import { emptyWorkspace, type Timing, type Timings } from '@crowd-control/core';
import type { DomainEvent } from '@crowd-control/protocol';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { formatClock } from '../../lib/format.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { agentSpawned, toolStarted, transcriptOf } from '../../testing/events.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { envelopes, FIXTURE_TIME, shopStarted } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { restoreViewport, stubViewportNarrowerThan } from '../../testing/viewport.ts';
import { SessionPage } from '../session/SessionPage.tsx';
import { SessionPanel } from '../session/SessionPanel.tsx';
import { MeasuredTimes } from './MeasuredTimes.tsx';
import { RunForecast } from './RunForecast.tsx';
import { StageForecast } from './StageForecast.tsx';
import { TimingsContext } from './timingsContext.ts';

const MINUTE = 1000 * 60; // 1 min
const STARTED_AT = FIXTURE_TIME;

function minutesAfterTheStart(minutes: number): number {
  return Date.parse(STARTED_AT) + minutes * MINUTE;
}

function clockAfter(minutes: number): string {
  return formatClock(new Date(minutesAfterTheStart(minutes)).toISOString()) ?? '';
}

function timing(overrides: Partial<Timing> = {}): Timing {
  return {
    key: 'agent:code-review',
    kind: 'agent',
    label: 'code-review',
    typicalMs: 12 * MINUTE,
    shortestMs: 8 * MINUTE,
    longestMs: 20 * MINUTE,
    runs: 5,
    lastAt: STARTED_AT,
    ...overrides,
  };
}

function keyed(...timings: Timing[]): Timings {
  return Object.fromEntries(timings.map((each) => [each.key, each]));
}

const REVIEW = keyed(timing());

function agentEnded(agentId: string): DomainEvent {
  return {
    type: 'agent.finished',
    payload: { sessionId: 's1', agentId, status: 'completed', summary: '' },
  };
}

function backgroundStarted(taskId: string, toolUseId: string | null): DomainEvent {
  return {
    type: 'background.started',
    payload: {
      sessionId: 's1',
      taskId,
      toolUseId,
      description: `work ${taskId}`,
      taskType: 'local_bash',
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: minutesAfterTheStart(3) });
});

afterEach(() => {
  vi.useRealTimers();
  restoreViewport();
});

describe('forecast of one run', () => {
  function renderRun(timings: Timings, saysWhenUnmeasured = false) {
    const { container } = renderWithPanel(
      <TimingsContext value={timings}>
        <RunForecast
          timingKey="agent:code-review"
          startedAt={STARTED_AT}
          saysWhenUnmeasured={saysWhenUnmeasured}
        />
      </TimingsContext>,
    );
    return container;
  }

  it('says how long it usually takes and when it should end', () => {
    expect(renderRun(REVIEW)).toHaveTextContent(
      `costuma levar 12 min · previsto para ${clockAfter(12)}`,
    );
  });

  it('past the usual time it says so, and promises no end', () => {
    vi.setSystemTime(minutesAfterTheStart(13));
    const container = renderRun(REVIEW);
    expect(container).toHaveTextContent('passou do costume (12 min)');
    expect(container).not.toHaveTextContent('previsto');
  });

  it('goes past the usual time while it is on the screen', async () => {
    const container = renderRun(REVIEW);
    vi.setSystemTime(minutesAfterTheStart(13));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(container).toHaveTextContent('passou do costume (12 min)');
  });

  it('without a measure it says nothing, unless it is asked to', () => {
    expect(renderRun({})).toBeEmptyDOMElement();
    expect(renderRun({}, true)).toHaveTextContent('sem tempo medido ainda');
  });
});

describe('forecast of what the session has running', () => {
  function renderStage(timings: Timings, ...events: DomainEvent[]) {
    const { container } = renderWithPanel(
      <TimingsContext value={timings}>
        <StageForecast transcript={transcriptOf(events)} />
      </TimingsContext>,
    );
    return container;
  }

  it('says when the last of them should end', () => {
    expect(renderStage(REVIEW, agentSpawned('ag1', 't1'))).toHaveTextContent(
      `Previsão desta etapa: ${clockAfter(12)}`,
    );
  });

  it('says how many have a measure when some have none', () => {
    expect(
      renderStage(
        REVIEW,
        agentSpawned('ag1', 't1'),
        agentSpawned('ag2', 't2'),
        backgroundStarted('b1', null),
      ),
    ).toHaveTextContent(/\(2 de 3 com tempo medido\)$/);
  });

  it('past the forecast it says so', () => {
    vi.setSystemTime(minutesAfterTheStart(13));
    expect(renderStage(REVIEW, agentSpawned('ag1', 't1'))).toHaveTextContent(
      /^Previsão desta etapa: passou do previsto$/,
    );
  });

  it('with nothing running, or nothing measured, it says nothing', () => {
    expect(renderStage(REVIEW)).toBeEmptyDOMElement();
    expect(renderStage(REVIEW, agentSpawned('ag1', 't1'), agentEnded('ag1'))).toBeEmptyDOMElement();
    expect(renderStage({}, agentSpawned('ag1', 't1'))).toBeEmptyDOMElement();
  });
});

describe('times measured on this machine', () => {
  function renderTimes(timings: Timings) {
    renderWithPanel(
      <TimingsContext value={timings}>
        <MeasuredTimes />
      </TimingsContext>,
    );
  }

  it('lists the agent types first, each with the usual time, the range and the runs', () => {
    renderTimes(
      keyed(
        timing({ key: 'command:make gate', kind: 'command', label: 'make gate', runs: 1 }),
        timing({ key: 'agent:security', label: 'security', runs: 2 }),
        timing(),
      ),
    );
    const rows = screen.getAllByRole('listitem').map((row) => row.textContent);
    expect(rows).toEqual([
      'code-reviewcostuma levar 12 min · de 8 min a 20 min · 5 rodadas',
      'securitycostuma levar 12 min · de 8 min a 20 min · 2 rodadas',
      'make gatecostuma levar 12 min · de 8 min a 20 min · 1 rodada',
    ]);
  });

  it('a range that starts and ends at the same time is not a range', () => {
    renderTimes(keyed(timing({ shortestMs: 12 * MINUTE, longestMs: 12 * MINUTE, runs: 1 })));
    expect(screen.getByRole('listitem')).toHaveTextContent('costuma levar 12 min · 1 rodada');
  });

  it('with nothing measured it says so', () => {
    renderTimes({});
    expect(screen.getByText('sem tempo medido ainda')).toBeVisible();
  });
});

describe('agents tab', () => {
  function renderAgents(timings: Timings, ...events: DomainEvent[]) {
    renderWithPanel(
      <TimingsContext value={timings}>
        <SessionPanel transcript={transcriptOf(events)} tab="agents" onTabChange={vi.fn()} />
      </TimingsContext>,
    );
    return within(screen.getByRole('tabpanel'));
  }

  it('an agent that runs says when it should end, and one that ended says nothing', () => {
    const panel = renderAgents(
      REVIEW,
      agentSpawned('ag1', 't1'),
      agentSpawned('ag2', 't2'),
      agentEnded('ag2'),
    );
    expect(panel.getAllByText('costuma levar 12 min')).toHaveLength(1);
  });

  it('what has no measure yet says so, agents and background work alike', () => {
    const panel = renderAgents({}, agentSpawned('ag1', 't1'), backgroundStarted('b1', null));
    expect(panel.getAllByText('sem tempo medido ainda')).toHaveLength(2);
  });

  it('a background command is measured by the command that started it', () => {
    const panel = renderAgents(
      keyed(timing({ key: 'command:make gate', kind: 'command', label: 'make gate' })),
      toolStarted('t1', 'Bash', { command: 'cd shop && make gate', run_in_background: true }),
      backgroundStarted('b1', 't1'),
    );
    expect(panel.getByText('costuma levar 12 min')).toBeVisible();
  });
});

describe('forecasts in a session', () => {
  const running: DomainEvent[] = [
    ...shopStarted,
    { type: 'session.state_changed', payload: { sessionId: 's1', state: 'working' } },
    toolStarted('t1', 'Agent', { description: 'Review it' }),
    agentSpawned('ag1', 't1'),
  ];

  function renderSession(timings: ApiClient['timings']) {
    const history = envelopes(running);
    let nextId = history.length + 1;
    const store = createPanelStore();
    store.getState().seedWorkspace(emptyWorkspace());
    for (const event of history) store.getState().applyEvent(event);
    renderWithPanel(<SessionPage />, {
      client: fakeClient({ sessionEvents: () => Promise.resolve(history), timings }),
      store,
      path: '/sessions/s1',
      routePattern: '/sessions/:sessionId',
    });
    return {
      user: userEvent.setup({ advanceTimers: vi.advanceTimersByTime }),
      happens: (event: DomainEvent) => {
        const [envelope] = envelopes([event], nextId);
        nextId += 1;
        if (!envelope) throw new Error('fixture without the event');
        act(() => {
          store.getState().applyEvent(envelope);
        });
      },
    };
  }

  it('the header, the agent block and the flow card carry it, with the times of the project', async () => {
    const timings = vi.fn<ApiClient['timings']>().mockResolvedValue(REVIEW);
    const { user } = renderSession(timings);
    expect(await screen.findByText(/^Previsão desta etapa: /)).toBeVisible();
    expect(timings).toHaveBeenCalledWith('p1');
    const conversation = within(screen.getByRole('region', { name: 'Conversa' }));
    expect(conversation.getByText('costuma levar 12 min')).toBeVisible();
    await user.click(screen.getByRole('tab', { name: 'Fluxo' }));
    expect(
      await screen.findByRole('button', { name: 'work of ag1, rodando' }),
    ).toHaveAccessibleDescription(/costuma levar 12 min.*previsto para/);
  });

  it('the flow read as a list carries it too', async () => {
    stubViewportNarrowerThan('md', 'shell', 'lg', 'panel');
    const { user } = renderSession(() => Promise.resolve(REVIEW));
    await user.click(await screen.findByRole('tab', { name: 'Fluxo' }));
    const list = within(await screen.findByRole('list', { name: 'Passos do fluxo' }));
    expect(await list.findByText('costuma levar 12 min')).toBeVisible();
  });

  it('on a phone the header carries it too', async () => {
    stubViewportNarrowerThan('sm', 'md', 'shell', 'lg', 'panel');
    renderSession(() => Promise.resolve(REVIEW));
    expect(await screen.findByText(/^Previsão desta etapa: /)).toBeVisible();
  });

  it('the times are read again when an agent ends, and only then', async () => {
    const timings = vi.fn<ApiClient['timings']>().mockResolvedValue(REVIEW);
    const { happens } = renderSession(timings);
    await screen.findByText(/^Previsão desta etapa: /);
    happens(agentSpawned('ag2', 't2'));
    expect(timings).toHaveBeenCalledTimes(1);
    happens(agentEnded('ag1'));
    await waitFor(() => {
      expect(timings).toHaveBeenCalledTimes(2);
    });
  });

  it('a service that has no times leaves the session as it is, without a forecast', async () => {
    renderSession(() => Promise.reject(new Error('no such route')));
    await screen.findByRole('region', { name: 'Conversa' });
    expect(screen.queryByText(/Previsão desta etapa/)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
