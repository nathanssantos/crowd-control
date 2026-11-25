import { applyToWorkspace, emptyWorkspace, type SessionSummary } from '@crowd-control/core';
import type { DomainEvent, SessionState } from '@crowd-control/protocol';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import { prepareForGuide } from '../../guides/signals.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { sizesOfControls } from '../../testing/controlSizes.ts';
import { envelopes, shopStarted } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { restoreViewport, stubViewportNarrowerThan } from '../../testing/viewport.ts';
import { useEngineChoice } from '../engine/useEngineChoice.ts';
import { SessionHeader, type SessionHeaderProps } from './SessionHeader.tsx';

function sessionAfter(events: DomainEvent[]): SessionSummary {
  const workspace = envelopes([...shopStarted, ...events]).reduce(
    applyToWorkspace,
    emptyWorkspace(),
  );
  const session = workspace.sessions.s1;
  if (!session) throw new Error('fixture without the session');
  return session;
}

function inState(state: SessionState): DomainEvent {
  return { type: 'session.state_changed', payload: { sessionId: 's1', state } };
}

function renderHeader(session: SessionSummary, overrides: Partial<ApiClient> = {}) {
  const interruptSession = vi.fn<ApiClient['interruptSession']>().mockResolvedValue(undefined);
  const setPermissionMode = vi.fn<ApiClient['setPermissionMode']>().mockResolvedValue(undefined);
  const onOpenPanel = vi.fn<() => void>();
  renderWithPanel(
    <SessionHeader session={session} projectName="Shop project" onOpenPanel={onOpenPanel} />,
    { client: fakeClient({ interruptSession, setPermissionMode, ...overrides }) },
  );
  return { interruptSession, setPermissionMode, onOpenPanel, user: userEvent.setup() };
}

function HeaderWithEngine(props: Omit<SessionHeaderProps, 'engineChoice'>) {
  const choice = useEngineChoice(null);
  return <SessionHeader {...props} engineChoice={choice} />;
}

describe('header of a session', () => {
  it('shows the project, the title, the state and the accumulated cost', () => {
    renderHeader(
      sessionAfter([
        inState('working'),
        {
          type: 'turn.finished',
          payload: {
            sessionId: 's1',
            outcome: 'success',
            isError: false,
            result: '',
            costUsd: 1.5,
            durationMs: 1,
            turns: 1,
            inputTokens: 1,
            outputTokens: 1,
          },
        },
      ]),
    );
    expect(screen.getByText('Shop project')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Shop' })).toBeInTheDocument();
    expect(screen.getByText('Trabalhando')).toBeInTheDocument();
    expect(screen.getByText('US$ 1,50')).toBeInTheDocument();
    expect(screen.getAllByText('Agente do projeto')).toHaveLength(2);
  });

  it.each(['working', 'waiting'] as const)('a %s session can be interrupted', async (state) => {
    const { interruptSession, user } = renderHeader(sessionAfter([inState(state)]));
    await user.click(screen.getByRole('button', { name: 'Interromper' }));
    expect(interruptSession).toHaveBeenCalledWith('s1');
  });

  it.each(['idle', 'failed', 'stopped'] as const)(
    'a %s session offers no interruption',
    (state) => {
      renderHeader(sessionAfter([inState(state)]));
      expect(screen.queryByRole('button', { name: 'Interromper' })).toBeNull();
    },
  );

  it('two clicks before the header renders again interrupt once', async () => {
    const { interruptSession } = renderHeader(sessionAfter([inState('working')]));
    const interrupt = screen.getByRole('button', { name: 'Interromper' });
    act(() => {
      interrupt.click();
      interrupt.click();
    });
    await waitFor(() => {
      expect(interrupt).toBeEnabled();
    });
    expect(interruptSession).toHaveBeenCalledTimes(1);
  });

  it('an interruption the service refused shows the error', async () => {
    const interruptSession = vi
      .fn<ApiClient['interruptSession']>()
      .mockRejectedValue(new ApiError(409, 'conflict', 'Nothing is running.'));
    const { user } = renderHeader(sessionAfter([inState('working')]), { interruptSession });
    await user.click(screen.getByRole('button', { name: 'Interromper' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Não deu para interromper.');
  });

  it('the permission mode of the session comes selected with its label', () => {
    renderHeader(
      sessionAfter([
        { type: 'session.permission_mode_changed', payload: { sessionId: 's1', mode: 'plan' } },
      ]),
    );
    expect(screen.getByRole('combobox', { name: 'Modo de permissão' })).toHaveTextContent(
      'Só planejar',
    );
  });

  it('choosing another permission mode asks the service to change it', async () => {
    const { setPermissionMode, user } = renderHeader(sessionAfter([]));
    await user.click(screen.getByRole('combobox', { name: 'Modo de permissão' }));
    await user.click(await screen.findByRole('option', { name: 'Aceitar edições' }));
    expect(setPermissionMode).toHaveBeenCalledWith('s1', 'acceptEdits');
  });

  it('the four permission modes are offered with their labels', async () => {
    const { user } = renderHeader(sessionAfter([]));
    await user.click(screen.getByRole('combobox', { name: 'Modo de permissão' }));
    const labels = (await screen.findAllByRole('option')).map((option) => option.textContent);
    expect(labels).toEqual([
      'Perguntar antes de agir',
      'Aceitar edições',
      'Só planejar',
      'Automático',
    ]);
  });

  it('a permission mode the panel does not know is shown as it came', () => {
    renderHeader({ ...sessionAfter([]), permissionMode: 'bypassPermissions' });
    expect(screen.getByRole('combobox', { name: 'Modo de permissão' })).toHaveTextContent(
      'bypassPermissions',
    );
  });

  it('a permission mode the service refused shows the error', async () => {
    const setPermissionMode = vi
      .fn<ApiClient['setPermissionMode']>()
      .mockRejectedValue(new ApiError(500, 'internal', 'The session is gone.'));
    const { user } = renderHeader(sessionAfter([]), { setPermissionMode });
    await user.click(screen.getByRole('combobox', { name: 'Modo de permissão' }));
    await user.click(await screen.findByRole('option', { name: 'Automático' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Não deu para trocar o modo.');
  });

  it('a session that has neither model nor effort yet shows only who leads it', () => {
    renderHeader(sessionAfter([]));
    expect(screen.getAllByText('Agente do projeto').length).toBeGreaterThan(0);
    expect(screen.queryByText(/esforço/)).toBeNull();
    expect(screen.queryByText(/não informado/)).toBeNull();
  });

  it('a session that only has what was asked for shows it, marked as not confirmed', () => {
    renderHeader(
      sessionAfter([
        {
          type: 'session.engine_chosen',
          payload: { sessionId: 's1', profile: 'complex', model: 'opus', effort: 'xhigh' },
        },
      ]),
    );
    expect(screen.getByText('opus')).toBeInTheDocument();
    expect(screen.getByText('xhigh')).toBeInTheDocument();
    expect(screen.getByText('(previsto)')).toBeInTheDocument();
  });

  it('the lead of the session shows the model and the effort the session reported', () => {
    renderHeader({ ...sessionAfter([]), model: 'model-x', effort: 'high' });
    const header = screen.getByRole('banner');
    expect(header).toHaveTextContent('model-x');
    expect(header).toHaveTextContent('esforço high');
  });

  it('a session that is not the project agent names its lead as the agent of the session', () => {
    renderHeader({ ...sessionAfter([]), main: false });
    expect(screen.getByText('Agente da sessão')).toBeInTheDocument();
  });

  it('the button of the panel opens it', async () => {
    const { onOpenPanel, user } = renderHeader(sessionAfter([]));
    await user.click(screen.getByRole('button', { name: 'Abrir o painel da sessão' }));
    expect(onOpenPanel).toHaveBeenCalledTimes(1);
  });

  it('a session that is not the project agent has no such mark', () => {
    renderHeader({ ...sessionAfter([]), main: false });
    expect(screen.queryByText('Agente do projeto')).toBeNull();
    expect(screen.getByText('Agente da sessão')).toBeInTheDocument();
  });

  it('the history button is there only when the page gives it somewhere to go', async () => {
    const onOpenHistory = vi.fn<() => void>();
    renderWithPanel(
      <SessionHeader
        session={sessionAfter([])}
        projectName="Shop project"
        onOpenHistory={onOpenHistory}
      />,
    );
    await userEvent.setup().click(screen.getByRole('button', { name: 'Histórico de conversas' }));
    expect(onOpenHistory).toHaveBeenCalledTimes(1);
  });

  it('without a place to go the header shows no history button', () => {
    renderHeader(sessionAfter([]));
    expect(screen.queryByRole('button', { name: 'Histórico de conversas' })).toBeNull();
  });

  it('a session that did not report its mode yet shows the default mode of the panel', () => {
    renderHeader(sessionAfter([]));
    expect(screen.getByRole('combobox', { name: 'Modo de permissão' })).toHaveTextContent(
      'Perguntar antes de agir',
    );
  });

  it('a mode changed while the agent works says for a moment when it takes effect', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const setPermissionMode = vi.fn<ApiClient['setPermissionMode']>().mockResolvedValue(undefined);
    renderWithPanel(
      <SessionHeader session={sessionAfter([inState('working')])} projectName="Shop project" />,
      { client: fakeClient({ setPermissionMode }) },
    );
    await user.click(screen.getByRole('combobox', { name: 'Modo de permissão' }));
    await user.click(screen.getByRole('option', { name: 'Automático' }));
    expect(
      await screen.findByText('Vale a partir do próximo passo do agente.'),
    ).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(7000));
    expect(screen.queryByText('Vale a partir do próximo passo do agente.')).toBeNull();
    vi.useRealTimers();
  });

  it('the engine of the next request is right before the mode, apart from what the session uses', () => {
    const session = { ...sessionAfter([inState('idle')]), model: 'model-x', effort: 'high' };
    renderWithPanel(<HeaderWithEngine session={session} />);
    const engine = screen.getByRole('button', { name: /^Motor: opus · / });
    const mode = screen.getByRole('combobox', { name: 'Modo de permissão' });
    expect(engine.compareDocumentPosition(mode)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByText('model-x')).toBeInTheDocument();
    expect(screen.getByText(/esforço/)).toBeInTheDocument();
  });

  it('the mode says what it is inside the control, without a label of its own', () => {
    renderHeader({ ...sessionAfter([inState('idle')]), permissionMode: 'auto' });
    expect(screen.getByRole('combobox', { name: 'Modo de permissão' })).toHaveTextContent(
      /^Modo · Automático$/,
    );
    expect(screen.getByText('Modo de permissão')).toHaveClass('sr-only');
  });

  it('every control of the header has the small size', () => {
    renderWithPanel(
      <HeaderWithEngine
        session={sessionAfter([inState('working')])}
        onOpenHistory={vi.fn()}
        onOpenPanel={vi.fn()}
        flowLine="1 de 2 concluído"
        onOpenFlow={vi.fn()}
      />,
    );
    const controls = [
      ...screen.getAllByRole('button', { name: /^(?!Fluxo: )/ }),
      screen.getByRole('combobox'),
    ];
    expect(controls).toHaveLength(5);
    expect(sizesOfControls(controls)).toEqual(['sm']);
  });

  it('a mode changed while the agent is not working shows no such hint', async () => {
    const { setPermissionMode, user } = renderHeader(sessionAfter([inState('idle')]));
    await user.click(screen.getByRole('combobox', { name: 'Modo de permissão' }));
    await user.click(screen.getByRole('option', { name: 'Automático' }));
    await waitFor(() => {
      expect(setPermissionMode).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByText('Vale a partir do próximo passo do agente.')).toBeNull();
  });
});

describe('header of a session on a phone', () => {
  beforeEach(() => {
    stubViewportNarrowerThan('sm', 'shell', 'panel');
  });

  afterEach(() => {
    restoreViewport();
  });

  it('keeps the title, the state and the interruption in reach, and the rest behind one button', () => {
    renderHeader(sessionAfter([inState('working')]));
    expect(screen.getByRole('heading', { name: 'Shop' })).toBeInTheDocument();
    expect(screen.getByText('Trabalhando')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Interromper' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mais opções da sessão' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Modo de permissão' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Motor/ })).toBeNull();
    expect(screen.queryByText(/Custo acumulado/)).toBeNull();
  });

  it('the interruption still asks the service once', async () => {
    const { interruptSession, user } = renderHeader(sessionAfter([inState('working')]));
    await user.click(screen.getByRole('button', { name: 'Interromper' }));
    expect(interruptSession).toHaveBeenCalledWith('s1');
  });

  it('the options hold the cost, the engine, the mode and the history', async () => {
    const onOpenHistory = vi.fn<() => void>();
    const setPermissionMode = vi.fn<ApiClient['setPermissionMode']>().mockResolvedValue(undefined);
    renderWithPanel(
      <HeaderWithEngine
        session={sessionAfter([inState('idle')])}
        projectName="Shop project"
        onOpenHistory={onOpenHistory}
      />,
      { client: fakeClient({ setPermissionMode }) },
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Mais opções da sessão' }));
    const options = screen.getByRole('dialog', { name: 'Opções da sessão' });
    expect(options).toHaveTextContent('Custo acumulado');
    expect(within(options).getByRole('button', { name: /^Motor: opus · / })).toHaveTextContent(
      /^opus · /,
    );

    await user.click(within(options).getByRole('combobox', { name: 'Modo de permissão' }));
    await user.click(screen.getByRole('option', { name: 'Só planejar' }));
    expect(setPermissionMode).toHaveBeenCalledWith('s1', 'plan');

    await user.click(within(options).getByRole('button', { name: 'Histórico de conversas' }));
    expect(onOpenHistory).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: 'Opções da sessão' })).toBeNull();
  });

  it('a guide that points at the mode opens the options by itself', () => {
    renderHeader(sessionAfter([inState('idle')]));
    act(() => {
      prepareForGuide('open-session-options');
    });
    expect(screen.getByRole('combobox', { name: 'Modo de permissão' })).toBeInTheDocument();
  });
});

describe('header of a session on a wide screen', () => {
  it('a guide that points at the mode opens nothing, because the mode is already there', () => {
    renderHeader(sessionAfter([inState('idle')]));
    act(() => {
      prepareForGuide('open-session-options');
    });
    expect(screen.queryByRole('dialog', { name: 'Opções da sessão' })).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Modo de permissão' })).toBeInTheDocument();
  });
});
