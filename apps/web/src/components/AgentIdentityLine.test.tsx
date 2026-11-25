import { applyToTranscript, emptyTranscript } from '@crowd-control/core';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { identityOfAgent, identityOfAsker, identityOfSession } from '../lib/agentIdentity.ts';
import type { SessionSummary } from '@crowd-control/core';
import { createPanelStore } from '../store/panelStore.ts';
import { envelopes } from '../testing/fixtures.ts';
import { renderWithPanel as render } from '../testing/renderWithPanel.tsx';
import { AgentIdentityLine } from './AgentIdentityLine.tsx';

type Lead = Pick<SessionSummary, 'main' | 'model' | 'effort' | 'chosenModel' | 'chosenEffort'>;

function lead(overrides: Partial<Lead> = {}): Lead {
  return {
    main: true,
    model: null,
    effort: null,
    chosenModel: null,
    chosenEffort: null,
    ...overrides,
  };
}

function agentAfter(spawn: {
  name: string | null;
  agentType: string | null;
  requestedModel: string | null;
  requestedEffort: string | null;
  observed?: { model: string | null; effort: string | null };
}) {
  const transcript = envelopes([
    {
      type: 'agent.spawned',
      payload: {
        sessionId: 's1',
        agentId: 'first',
        toolUseId: null,
        parentAgentId: null,
        name: 'counter',
        description: 'first agent',
        agentType: null,
        taskType: null,
        requestedModel: null,
        requestedEffort: null,
        background: false,
      },
    },
    {
      type: 'agent.spawned',
      payload: {
        sessionId: 's1',
        agentId: 'ag',
        toolUseId: null,
        parentAgentId: null,
        description: 'work',
        taskType: null,
        background: false,
        name: spawn.name,
        agentType: spawn.agentType,
        requestedModel: spawn.requestedModel,
        requestedEffort: spawn.requestedEffort,
      },
    },
    ...(spawn.observed
      ? [
          {
            type: 'agent.observed' as const,
            payload: { sessionId: 's1', agentId: 'ag', agentToolUseId: null, ...spawn.observed },
          },
        ]
      : []),
  ]).reduce(applyToTranscript, emptyTranscript('s1'));
  const agent = transcript.agents.ag;
  if (!agent) throw new Error('fixture without the agent');
  return agent;
}

const unnamed = { name: null, agentType: null, requestedModel: null, requestedEffort: null };

describe('identity of an agent', () => {
  it('an agent with a name shows the name', () => {
    render(
      <AgentIdentityLine
        identity={identityOfAgent(agentAfter({ ...unnamed, name: 'contador' }))}
      />,
    );
    expect(screen.getByText('contador')).toBeInTheDocument();
  });

  it('an agent without name shows its type and its number within the type', () => {
    render(
      <AgentIdentityLine
        identity={identityOfAgent(agentAfter({ ...unnamed, agentType: 'code-review' }))}
      />,
    );
    expect(screen.getByText('code-review 1')).toBeInTheDocument();
  });

  it('an agent without name and type is called by its order in the session', () => {
    render(<AgentIdentityLine identity={identityOfAgent(agentAfter(unnamed))} />);
    expect(screen.getByText('Agente 2')).toBeInTheDocument();
  });

  it('a model and an effort that nobody informed leave the line', () => {
    const { container } = render(
      <AgentIdentityLine identity={identityOfAgent(agentAfter(unnamed))} />,
    );
    expect(container).toHaveTextContent(/^Agente 2$/);
  });

  it('a model the engine lists without effort levels says that it takes none', () => {
    const store = createPanelStore();
    const history = envelopes([
      {
        type: 'session.capabilities',
        payload: {
          sessionId: 's1',
          models: [{ value: 'haiku', displayName: 'Haiku', description: '', effortLevels: [] }],
          agentTypes: [],
        },
      },
    ]);
    store.getState().beginSession('s1');
    store.getState().hydrateSession('s1', history);
    render(
      <AgentIdentityLine
        identity={identityOfAgent(
          agentAfter({
            ...unnamed,
            requestedModel: 'haiku',
            requestedEffort: 'low',
            observed: { model: 'model-haiku-small', effort: null },
          }),
        )}
      />,
      { store },
    );
    expect(screen.getByText('sem nível de esforço')).toBeInTheDocument();
    expect(screen.queryByText('low')).toBeNull();
  });

  it('a model that takes effort and has none reported leaves the effort out', () => {
    const { container } = render(
      <AgentIdentityLine
        identity={identityOfAgent(
          agentAfter({ ...unnamed, observed: { model: 'opus', effort: null } }),
        )}
      />,
    );
    expect(container).toHaveTextContent(/^Agente 2·Modelo:opus$/);
  });

  it('a model and an effort that were only requested are marked as assumed', async () => {
    render(
      <AgentIdentityLine
        identity={identityOfAgent(
          agentAfter({ ...unnamed, requestedModel: 'haiku', requestedEffort: 'low' }),
        )}
      />,
    );
    expect(screen.getByText('haiku')).toBeInTheDocument();
    expect(screen.getAllByText('(previsto)')).toHaveLength(2);
    await userEvent.setup().hover(screen.getByText('haiku'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Previsto. O Claude Code ainda não confirmou este valor.',
    );
  });

  it('a model and an effort the engine confirmed lose the assumed mark', () => {
    render(
      <AgentIdentityLine
        identity={identityOfAgent(
          agentAfter({
            ...unnamed,
            requestedModel: 'haiku',
            requestedEffort: 'low',
            observed: { model: 'model-small', effort: 'low' },
          }),
        )}
      />,
    );
    expect(screen.getByText('model-small')).toBeInTheDocument();
    expect(screen.queryByText('(previsto)')).toBeNull();
  });

  it('the lead of the main session is the project agent, with what was observed first', () => {
    render(
      <AgentIdentityLine
        identity={identityOfSession(lead({ model: 'model-x' }), {
          model: 'model-y',
          effort: 'xhigh',
        })}
      />,
    );
    expect(screen.getByText('Agente do projeto')).toBeInTheDocument();
    expect(screen.getByText('model-y')).toBeInTheDocument();
    expect(screen.getByText('xhigh')).toBeInTheDocument();
  });

  it('the lead of a parallel session is the agent of the session', () => {
    render(<AgentIdentityLine identity={identityOfSession(lead({ main: false }))} />);
    expect(screen.getByText('Agente da sessão')).toBeInTheDocument();
  });

  it('who asks is the lead of the session when no subagent is named', () => {
    const asker = { agentId: null, name: null, agentType: null, model: 'm', effort: 'high' };
    expect(identityOfAsker(asker, lead()).name).toBe('Agente do projeto');
    expect(identityOfAsker(asker, lead({ main: false })).name).toBe('Agente da sessão');
    expect(identityOfAsker(asker, undefined).name).toBe('Agente do projeto');
  });

  it('a subagent that asks is named, typed or called a subagent, in this order', () => {
    const asker = { agentId: 'ag1', name: null, agentType: null, model: null, effort: null };
    expect(identityOfAsker({ ...asker, name: 'contador' }, undefined).name).toBe('contador');
    expect(identityOfAsker({ ...asker, agentType: 'code-review' }, undefined).name).toBe(
      'code-review',
    );
    expect(identityOfAsker(asker, undefined).name).toBe('Subagente');
  });

  it('the stacked form keeps the three parts', () => {
    render(
      <AgentIdentityLine
        stacked
        identity={identityOfSession(lead({ model: 'model-x', effort: 'low' }))}
      />,
    );
    expect(screen.getByText('Agente do projeto')).toBeInTheDocument();
    expect(screen.getByText('model-x')).toBeInTheDocument();
    expect(screen.getByText('low')).toBeInTheDocument();
  });

  it('an effort the engine lowered shows the one in use and explains what was asked', async () => {
    render(
      <AgentIdentityLine
        identity={identityOfSession(
          lead({ model: 'model-x', effort: 'high', chosenEffort: 'xhigh' }),
          { model: 'model-x', effort: 'high' },
        )}
      />,
    );
    expect(screen.getByText('high')).toBeInTheDocument();
    await userEvent.setup().hover(screen.getByText('high'));
    expect(
      await screen.findByRole('tooltip', { name: 'pedido: xhigh · em uso: high' }),
    ).toBeInTheDocument();
  });

  it('an effort that is the one asked for has no note', () => {
    render(
      <AgentIdentityLine
        identity={identityOfSession(
          lead({ model: 'model-x', effort: 'xhigh', chosenEffort: 'xhigh' }),
        )}
      />,
    );
    expect(screen.queryByText(/pedido:/)).toBeNull();
  });

  it('an effort that was asked for and not yet confirmed is marked as assumed', () => {
    render(
      <AgentIdentityLine
        identity={identityOfSession(lead({ model: 'model-x', chosenEffort: 'xhigh' }))}
      />,
    );
    expect(screen.getByText('xhigh')).toBeInTheDocument();
    expect(screen.getAllByText('(previsto)')).toHaveLength(1);
  });
});
