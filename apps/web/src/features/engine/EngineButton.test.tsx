import { emptyWorkspace, type SessionSummary } from '@crowd-control/core';
import type { DomainEvent, EngineProfiles, ModelOption } from '@crowd-control/protocol';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { envelopes, shopStarted } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { Composer } from '../requests/Composer.tsx';
import { RequestDialog } from '../requests/RequestDialog.tsx';
import { EngineButton } from './EngineButton.tsx';
import {
  effortsLowestFirst,
  modelsToOffer,
  nearestEffort,
  whatChanged,
  withoutTheSent,
  withPickedModel,
} from './engineChoice.ts';
import { useEngineChoice } from './useEngineChoice.ts';

const MODELS: ModelOption[] = [
  {
    value: 'opus',
    displayName: 'Opus',
    description: 'The most capable.',
    effortLevels: ['max', 'low', 'xhigh', 'medium', 'high'],
  },
  {
    value: 'sonnet',
    displayName: 'Sonnet',
    description: 'Fast and capable.',
    effortLevels: ['low', 'medium', 'high'],
  },
  { value: 'haiku', displayName: 'Haiku', description: 'The quickest.', effortLevels: ['low'] },
];

const PROFILES: EngineProfiles = {
  complex: { model: 'opus', effort: 'xhigh' },
  simple: { model: 'opus', effort: 'medium' },
};

describe('choice of model and effort', () => {
  it('the efforts go from the lowest to the highest, whatever the order they came in', () => {
    expect(effortsLowestFirst(['max', 'low', 'xhigh'])).toEqual(['low', 'xhigh', 'max']);
  });

  it('an effort the model does not accept moves to the nearest one, and a tie goes down', () => {
    expect(nearestEffort(['low', 'medium', 'high'], 'xhigh')).toBe('high');
    expect(nearestEffort(['low'], 'max')).toBe('low');
    expect(nearestEffort(['low', 'max'], 'high')).toBe('low');
    expect(nearestEffort(['low', 'medium'], 'medium')).toBe('medium');
    expect(nearestEffort(['low', 'medium'], null)).toBeNull();
  });

  it('picking a model keeps the effort when it fits and moves it when it does not', () => {
    const base = { model: 'opus', effort: 'xhigh' as const };
    expect(withPickedModel(MODELS, base, {}, 'sonnet')).toEqual({
      model: 'sonnet',
      effort: 'high',
    });
    expect(withPickedModel(MODELS, base, { effort: 'low' }, 'sonnet')).toEqual({
      model: 'sonnet',
      effort: 'low',
    });
  });

  it('only what differs from what the session has counts as changed', () => {
    const base = { model: 'opus', effort: 'xhigh' as const };
    expect(whatChanged(base, {})).toEqual({});
    expect(whatChanged(base, { model: 'opus', effort: 'xhigh' })).toEqual({});
    expect(whatChanged(base, { effort: 'max' })).toEqual({ effort: 'max' });
    expect(whatChanged(base, { model: 'sonnet', effort: 'high' })).toEqual({
      model: 'sonnet',
      effort: 'high',
    });
  });

  it('what was sent is spent, and what was picked after it stays', () => {
    expect(withoutTheSent({ effort: 'max' }, { effort: 'max' })).toEqual({});
    expect(withoutTheSent({ model: 'sonnet', effort: 'low' }, { effort: 'max' })).toEqual({
      model: 'sonnet',
      effort: 'low',
    });
    expect(
      withoutTheSent({ model: 'sonnet', effort: 'low' }, { model: 'sonnet', effort: 'max' }),
    ).toEqual({ effort: 'low' });
  });

  it('before a session reports its models, the models of the two task profiles are offered', () => {
    expect(modelsToOffer(MODELS, PROFILES)).toBe(MODELS);
    expect(
      modelsToOffer([], { ...PROFILES, simple: { model: 'sonnet', effort: 'medium' } }).map(
        (model) => model.value,
      ),
    ).toEqual(['opus', 'sonnet']);
    expect(modelsToOffer([], PROFILES).map((model) => model.value)).toEqual(['opus']);
  });
});

function workspaceWithProfiles() {
  const workspace = emptyWorkspace();
  return { ...workspace, settings: { ...workspace.settings, profiles: PROFILES } };
}

function engineChosen(model: string, effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max') {
  return {
    type: 'session.engine_chosen',
    payload: { sessionId: 's1', profile: 'custom', model, effort },
  } satisfies DomainEvent;
}

function ButtonAndComposer({ session }: { session: SessionSummary }) {
  const choice = useEngineChoice({
    sessionId: session.id,
    chosenModel: session.chosenModel,
    chosenEffort: session.chosenEffort,
  });
  return (
    <>
      <EngineButton choice={choice} />
      <Composer sessionId="s1" projectId="p1" working={false} engineChoice={choice} />
    </>
  );
}

function renderComposer(events: DomainEvent[] = []) {
  const history = envelopes([
    ...shopStarted,
    { type: 'session.capabilities', payload: { sessionId: 's1', models: MODELS, agentTypes: [] } },
    ...events,
  ]);
  const store = createPanelStore();
  store.getState().seedWorkspace(workspaceWithProfiles());
  for (const event of history) store.getState().applyEvent(event);
  store.getState().beginSession('s1');
  store.getState().hydrateSession('s1', history);
  const session = store.getState().workspace.sessions.s1;
  if (!session) throw new Error('fixture without the session');
  const createRequest = vi
    .fn<ApiClient['createRequest']>()
    .mockResolvedValue({ requestId: 'r1', sessionId: 's1' });
  renderWithPanel(<ButtonAndComposer session={session} />, {
    store,
    client: fakeClient({ createRequest }),
  });
  return {
    createRequest,
    store,
    user: userEvent.setup(),
    field: screen.getByRole('textbox', { name: 'Mensagem para o agente' }),
  };
}

function itemTitles(group: HTMLElement): string[] {
  return within(group)
    .getAllByRole('menuitemradio')
    .map((item) => item.textContent);
}

describe('engine button of a session', () => {
  it('says the model and the effort of the next request, and names itself with them', () => {
    renderComposer();
    const button = screen.getByRole('button', { name: 'Motor: opus · xhigh' });
    expect(button).toHaveTextContent('opus · xhigh');
  });

  it('a session set to something else opens on what it is set to', () => {
    renderComposer([engineChosen('sonnet', 'low')]);
    expect(screen.getByRole('button', { name: 'Motor: sonnet · low' })).toBeInTheDocument();
  });

  it('opens one menu named "Motor", with the efforts of the model and then the models', async () => {
    const { user } = renderComposer();
    await user.click(screen.getByRole('button', { name: 'Motor: opus · xhigh' }));
    const menu = screen.getByRole('menu', { name: 'Motor' });
    const efforts = within(menu).getByRole('group', { name: 'Esforço' });
    expect(itemTitles(efforts)).toEqual([
      'lowConsulta e ajuste pequeno',
      'mediumtarefa simplesTarefa simples',
      'highTarefa complexa',
      'xhightarefa complexaTrabalho longo e difícil',
      'maxO problema mais difícil',
    ]);
    expect(within(efforts).getByRole('menuitemradio', { name: /^xhigh/ })).toBeChecked();
    const models = within(menu).getByRole('group', { name: 'Modelo' });
    expect(itemTitles(models)).toEqual([
      'OpusThe most capable.',
      'SonnetFast and capable.',
      'HaikuThe quickest.',
    ]);
    expect(within(models).getByRole('menuitemradio', { name: /^Opus/ })).toBeChecked();
    expect(within(menu).getByText('Vale para o próximo pedido.')).toBeVisible();
  });

  it('the two tags follow the task profiles of the settings', async () => {
    const { store, user } = renderComposer();
    const [changed] = envelopes(
      [
        {
          type: 'workspace.settings_changed',
          payload: {
            settings: {
              ...store.getState().workspace.settings,
              profiles: {
                complex: { model: 'opus', effort: 'max' },
                simple: { model: 'opus', effort: 'low' },
              },
            },
          },
        },
      ],
      50,
    );
    if (!changed) throw new Error('fixture without the settings change');
    store.getState().applyEvent(changed);
    await user.click(await screen.findByRole('button', { name: 'Motor: opus · max' }));
    const efforts = screen.getByRole('group', { name: 'Esforço' });
    expect(within(efforts).getByRole('menuitemradio', { name: /^max/ })).toHaveTextContent(
      'tarefa complexa',
    );
    expect(within(efforts).getByRole('menuitemradio', { name: /^low/ })).toHaveTextContent(
      'tarefa simples',
    );
    expect(within(efforts).getByRole('menuitemradio', { name: /^xhigh/ })).not.toHaveTextContent(
      /tarefa (complexa|simples)/,
    );
  });

  it('a request sent without touching the button carries neither model nor effort nor profile', async () => {
    const { createRequest, field, user } = renderComposer();
    await user.type(field, 'Go on{Enter}');
    expect(createRequest).toHaveBeenCalledWith({
      projectId: 'p1',
      text: 'Go on',
      target: { kind: 'session', sessionId: 's1' },
      attachments: [],
    });
  });

  it('a picked effort goes in the next request, alone, and the button shows it at once', async () => {
    const { createRequest, field, user } = renderComposer();
    await user.click(screen.getByRole('button', { name: 'Motor: opus · xhigh' }));
    await user.click(screen.getByRole('menuitemradio', { name: /^max/ }));
    await user.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: 'Motor: opus · max' })).toBeInTheDocument();
    await user.type(field, 'Think hard{Enter}');
    const body = createRequest.mock.calls[0]?.[0];
    expect(body).toMatchObject({ text: 'Think hard', effort: 'max' });
    expect(body).not.toHaveProperty('model');
    expect(body).not.toHaveProperty('profile');
  });

  it('a picked model moves an effort it does not accept, and both go in the request', async () => {
    const { createRequest, field, user } = renderComposer();
    await user.click(screen.getByRole('button', { name: 'Motor: opus · xhigh' }));
    await user.click(screen.getByRole('menuitemradio', { name: /^Sonnet/ }));
    const efforts = screen.getByRole('group', { name: 'Esforço' });
    expect(itemTitles(efforts)).toEqual([
      'lowConsulta e ajuste pequeno',
      'mediumtarefa simplesTarefa simples',
      'highTarefa complexa',
    ]);
    expect(within(efforts).getByRole('menuitemradio', { name: /^high/ })).toBeChecked();
    await user.keyboard('{Escape}');
    await user.type(field, 'Quick one{Enter}');
    expect(createRequest.mock.calls[0]?.[0]).toMatchObject({ model: 'sonnet', effort: 'high' });
  });

  it('picking back what the session already has sends nothing', async () => {
    const { createRequest, field, user } = renderComposer();
    await user.click(screen.getByRole('button', { name: 'Motor: opus · xhigh' }));
    await user.click(screen.getByRole('menuitemradio', { name: /^max/ }));
    await user.click(screen.getByRole('menuitemradio', { name: /^xhigh/ }));
    await user.keyboard('{Escape}');
    await user.type(field, 'Same as before{Enter}');
    const body = createRequest.mock.calls[0]?.[0];
    expect(body).not.toHaveProperty('effort');
    expect(body).not.toHaveProperty('model');
  });

  it('after the request goes, the choice is spent: the next one sends nothing again', async () => {
    const { createRequest, field, user } = renderComposer();
    await user.click(screen.getByRole('button', { name: 'Motor: opus · xhigh' }));
    await user.click(screen.getByRole('menuitemradio', { name: /^low/ }));
    await user.keyboard('{Escape}');
    await user.type(field, 'First{Enter}');
    await waitFor(() => {
      expect(field).toHaveValue('');
    });
    await user.type(field, 'Second{Enter}');
    expect(createRequest.mock.calls[1]?.[0]).not.toHaveProperty('effort');
  });

  it('works by keyboard: arrows move, Enter picks, Escape gives the focus back', async () => {
    const { user } = renderComposer();
    const button = screen.getByRole('button', { name: 'Motor: opus · xhigh' });
    button.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('menu', { name: 'Motor' })).toBeInTheDocument();
    await user.keyboard('{ArrowDown}{Enter}');
    expect(screen.getByRole('menuitemradio', { name: /^medium/ })).toBeChecked();
    expect(screen.getByRole('menu', { name: 'Motor' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('button', { name: 'Motor: opus · medium' })).toHaveFocus();
  });
});

describe('engine button of the new request', () => {
  function renderDialog(events: DomainEvent[] = []) {
    const store = createPanelStore();
    store.getState().seedWorkspace(workspaceWithProfiles());
    for (const event of envelopes([...shopStarted, ...events])) store.getState().applyEvent(event);
    const createRequest = vi
      .fn<ApiClient['createRequest']>()
      .mockResolvedValue({ requestId: 'r9', sessionId: 's9' });
    renderWithPanel(<RequestDialog onClose={() => undefined} onAddProject={() => undefined} />, {
      store,
      client: fakeClient({ createRequest }),
    });
    return { createRequest, user: userEvent.setup() };
  }

  it('takes the place of the two task choices', () => {
    renderDialog();
    expect(screen.getByRole('button', { name: 'Motor: opus · xhigh' })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Complexa' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Simples' })).toBeNull();
  });

  it('for the project agent it opens on what that session is set to, and for a new session on the default', async () => {
    const { user } = renderDialog([engineChosen('opus', 'low')]);
    expect(screen.getByRole('button', { name: 'Motor: opus · low' })).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Sessão nova, em paralelo' }));
    expect(screen.getByRole('button', { name: 'Motor: opus · xhigh' })).toBeInTheDocument();
  });

  it('before any session reported its models, it offers the models of the task profiles', async () => {
    const { user } = renderDialog();
    await user.click(screen.getByRole('button', { name: 'Motor: opus · xhigh' }));
    expect(itemTitles(screen.getByRole('group', { name: 'Modelo' }))).toEqual(['opus']);
  });

  it('sends the effort only when it was picked', async () => {
    const { createRequest, user } = renderDialog();
    await user.type(screen.getByRole('textbox', { name: 'Pedido' }), 'Log two hours');
    await user.click(screen.getByRole('button', { name: 'Motor: opus · xhigh' }));
    await user.click(screen.getByRole('menuitemradio', { name: /^medium/ }));
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: /^Enviar/ }));
    const body = createRequest.mock.calls[0]?.[0];
    expect(body).toMatchObject({ text: 'Log two hours', effort: 'medium' });
    expect(body).not.toHaveProperty('profile');
    expect(body).not.toHaveProperty('model');
  });
});
