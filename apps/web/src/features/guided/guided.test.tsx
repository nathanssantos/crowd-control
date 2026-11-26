import { emptyWorkspace } from '@crowd-control/core';
import type { DomainEvent, WorkAction, WorkActionsResponse } from '@crowd-control/protocol';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { createPanelStore, type PanelStore } from '../../store/panelStore.ts';
import {
  agentSpawned,
  assistantSaid,
  toolFinished,
  toolStarted,
  transcriptOf,
} from '../../testing/events.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { attentionItem, envelopes, FIXTURE_TIME, shopStarted } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { restoreViewport, stubViewportNarrowerThan } from '../../testing/viewport.ts';
import { AttentionCard } from '../attention/AttentionCard.tsx';
import { GuidedSessionRequests } from '../requests/GuidedSessionRequests.tsx';
import { RequestDialog } from '../requests/RequestDialog.tsx';
import { Conversation } from '../session/Conversation.tsx';
import { SessionHeader } from '../session/SessionHeader.tsx';
import { SessionPanel } from '../session/SessionPanel.tsx';
import { SettingsForm } from '../settings/SettingsForm.tsx';

function guidedStore(events: DomainEvent[] = shopStarted, guided = true): PanelStore {
  const store = createPanelStore();
  const workspace = emptyWorkspace();
  store.getState().seedWorkspace({
    ...workspace,
    settings: { ...workspace.settings, interfaceMode: guided ? 'guided' : 'full' },
  });
  for (const event of envelopes(events)) store.getState().applyEvent(event);
  return store;
}

const turnDone: DomainEvent = {
  type: 'turn.finished',
  payload: {
    sessionId: 's1',
    outcome: 'success',
    isError: false,
    result: '',
    costUsd: 0.42,
    durationMs: 134000,
    turns: 1,
    inputTokens: 1,
    outputTokens: 1,
  },
};

const WORKED: DomainEvent[] = [
  {
    type: 'message.assistant',
    payload: {
      sessionId: 's1',
      messageId: 'm0',
      agentToolUseId: null,
      kind: 'thinking',
      text: 'I should read the tests first.',
    },
  },
  toolStarted('t1', 'Read', { file_path: 'src/cart.ts' }),
  toolFinished('t1', 'export const cart = 1;'),
  toolStarted('t2', 'Bash', { command: 'pnpm test' }),
  toolFinished('t2', 'FAIL cart', { isError: true }),
  toolStarted('t3', 'Edit', { file_path: 'src/cart.ts' }),
  toolFinished('t3', 'ok'),
  toolStarted('t-agent', 'Agent', { description: 'Review the change' }),
  agentSpawned('ag1', 't-agent'),
  assistantSaid('m1', 'The cart total now includes the discount.'),
  turnDone,
];

describe('the conversation in guided mode', () => {
  function renderGuided(events: DomainEvent[], guided = true) {
    renderWithPanel(<Conversation transcript={transcriptOf(events)} />, {
      store: guidedStore(shopStarted, guided),
    });
    return screen.getByRole('region', { name: 'Conversa' });
  }

  it('tells the work in plain words, with no command, no file path and no reasoning', () => {
    const conversation = renderGuided(WORKED);
    expect(conversation).toHaveTextContent(
      'O agente leu 1 arquivo, mudou 1 arquivo e rodou 1 comando.',
    );
    expect(conversation).toHaveTextContent('1 coisa não deu certo');
    expect(conversation).not.toHaveTextContent('pnpm test');
    expect(conversation).not.toHaveTextContent('src/cart.ts');
    expect(conversation).not.toHaveTextContent('FAIL cart');
    expect(within(conversation).queryByText('Raciocínio')).toBeNull();
    expect(conversation).toHaveTextContent('The cart total now includes the discount.');
  });

  it('a helper says what it does and how it stands, without its insides', () => {
    const conversation = renderGuided(WORKED);
    expect(within(conversation).getByText('Um ajudante: Review the change')).toBeVisible();
    expect(conversation).toHaveTextContent('Rodando');
    expect(conversation).not.toHaveTextContent('model-x');
  });

  it('the end of a turn says it is done, without time or cost', () => {
    const conversation = renderGuided(WORKED);
    expect(conversation).toHaveTextContent('Pronto');
    expect(conversation).not.toHaveTextContent('US$');
    expect(conversation).not.toHaveTextContent('Turno concluído');
  });

  it('out of guided mode the same work keeps its technical lines', () => {
    const conversation = renderGuided(WORKED, false);
    expect(conversation).not.toHaveTextContent('O agente leu');
    expect(conversation).toHaveTextContent('Turno concluído');
  });

  it('what the agent is doing now is said with plain words, and the seconds stay plain', () => {
    const store = guidedStore();
    store.getState().applyLive(
      {
        live: 'activity',
        sessionId: 's1',
        agentToolUseId: null,
        activity: { kind: 'tool_progress', toolUseId: 't9', toolName: 'Bash', elapsedSeconds: 12 },
      },
      0,
    );
    renderWithPanel(<Conversation transcript={transcriptOf([])} workingSince={FIXTURE_TIME} />, {
      store,
    });
    expect(screen.getByText('Rodando um comando há')).toHaveClass('text-shimmer');
    expect(screen.getByText('12 s')).not.toHaveClass('text-shimmer');
  });
});

describe('who leads a session, in guided mode', () => {
  it('is said by name only, without model and effort', () => {
    const store = guidedStore([
      ...shopStarted,
      {
        type: 'session.engine_chosen',
        payload: { sessionId: 's1', profile: 'complex', model: 'opus', effort: 'high' },
      },
    ]);
    renderWithPanel(<AttentionCard item={attentionItem()} />, { store });
    const card = screen.getByRole('article', { name: 'Leave draft' });
    expect(card).toHaveTextContent('Agente do projeto');
    expect(card).not.toHaveTextContent('opus');
    expect(card).not.toHaveTextContent('esforço');
  });
});

describe('the header of a session in guided mode', () => {
  it('keeps the title, the state and the interruption, and drops the engine, the mode and the cost', () => {
    const store = guidedStore([
      ...shopStarted,
      { type: 'session.state_changed', payload: { sessionId: 's1', state: 'working' } },
    ]);
    const session = store.getState().workspace.sessions.s1;
    if (!session) throw new Error('fixture without the session');
    renderWithPanel(<SessionHeader session={session} projectName="Shop" />, { store });
    expect(screen.getByRole('heading', { name: 'Shop' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Interromper' })).toBeVisible();
    expect(screen.queryByRole('combobox', { name: 'Modo de permissão' })).toBeNull();
    expect(screen.queryByText(/Custo acumulado/)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Motor/ })).toBeNull();
  });
});

describe('the session panel in guided mode', () => {
  it('has no technical details tab, and an agent shows no tokens', () => {
    renderWithPanel(
      <SessionPanel
        transcript={transcriptOf([
          toolStarted('t-agent', 'Agent', {}),
          agentSpawned('ag1', 't-agent'),
        ])}
        tab="agents"
        onTabChange={vi.fn()}
      />,
      { store: guidedStore() },
    );
    expect(screen.queryByRole('tab', { name: 'Detalhes' })).toBeNull();
    expect(screen.getByRole('tabpanel')).not.toHaveTextContent('Tokens');
  });
});

describe('answering in guided mode', () => {
  function renderCard(overrides: Parameters<typeof attentionItem>[0] = {}) {
    const resolveAttention = vi.fn<ApiClient['resolveAttention']>().mockResolvedValue(undefined);
    renderWithPanel(<AttentionCard item={attentionItem(overrides)} />, {
      store: guidedStore(),
      client: fakeClient({ resolveAttention }),
    });
    return { resolveAttention, user: userEvent.setup() };
  }

  it('a permission says what will happen in plain words, with the command behind a disclosure', async () => {
    const { user } = renderCard();
    const card = screen.getByRole('article', { name: 'Leave draft' });
    expect(card).toHaveTextContent('O agente vai rodar um comando no seu computador.');
    expect(within(card).queryByText('gh pr ready 12')).toBeNull();
    await user.click(within(card).getByRole('button', { name: 'Ver os detalhes técnicos' }));
    expect(within(card).getByText('gh pr ready 12')).toBeVisible();
  });

  it('two big buttons answer it at once, and "allow always" is not offered', async () => {
    const { resolveAttention, user } = renderCard();
    const yes = screen.getByRole('button', { name: 'Sim, pode' });
    expect(yes).toHaveClass('min-h-11');
    expect(screen.queryByRole('button', { name: /Permitir sempre/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Não' }));
    expect(resolveAttention).toHaveBeenCalledWith('a1', { decision: 'deny' });
    expect(screen.queryByRole('textbox', { name: /Motivo/ })).toBeNull();
  });

  it.each([
    [
      'Write',
      { file_path: '/repos/shop/notes.txt' },
      'O agente vai criar ou substituir o arquivo notes.txt.',
    ],
    ['Edit', { file_path: 'src/cart.ts' }, 'O agente vai mudar o arquivo cart.ts.'],
    ['WebFetch', { url: 'https://example.test' }, 'O agente vai abrir uma página da internet.'],
    ['mcp__board__move_card', {}, 'O agente vai usar a ferramenta move_card do serviço board.'],
    ['NotebookRead', {}, 'O agente vai usar a ferramenta NotebookRead.'],
  ])('%s is said in plain words', (toolName, input, sentence) => {
    renderCard({ toolName, input, title: 'Do it' });
    expect(screen.getByRole('article', { name: 'Do it' })).toHaveTextContent(sentence);
  });

  it('an action the automatic mode blocked says why, and keeps the choice to keep it blocked', async () => {
    const { resolveAttention, user } = renderCard({ origin: 'auto_denied', startsOnDecline: true });
    expect(
      screen.getByText('O modo automático barrou esta ação porque ela pode ser arriscada.'),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Manter barrado' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Deixar fazer mesmo assim' }));
    expect(resolveAttention).toHaveBeenCalledWith('a1', { decision: 'allow' });
  });

  it('a question is answered with a big button', () => {
    renderCard({
      kind: 'question',
      toolName: 'AskUserQuestion',
      title: 'Hours',
      questions: [
        {
          question: 'How many hours?',
          header: 'Hours',
          multiSelect: false,
          options: [{ label: '1 hour', description: '' }],
        },
      ],
    });
    expect(screen.getByRole('button', { name: 'Responder' })).toHaveClass('min-h-11');
  });
});

const ACTIONS: WorkAction[] = [
  { label: 'Implementar', icon: 'build', request: '/implement {key} {title}', to: 'new_session' },
  {
    label: 'Tirar uma dúvida',
    icon: 'ask',
    request: 'Tenho uma dúvida sobre o projeto.',
    to: 'project_agent',
  },
];
const DECLARED: WorkActionsResponse = { declared: true, actions: ACTIONS, problems: [] };

describe('asking by form in guided mode', () => {
  function renderDialog(actions: WorkActionsResponse = DECLARED) {
    const createRequest = vi
      .fn<ApiClient['createRequest']>()
      .mockResolvedValue({ requestId: 'r1', sessionId: 's9' });
    const workActions = vi.fn<ApiClient['workActions']>().mockResolvedValue(actions);
    renderWithPanel(<RequestDialog onClose={vi.fn()} onAddProject={vi.fn()} />, {
      store: guidedStore(),
      client: fakeClient({ createRequest, workActions }),
    });
    return { createRequest, workActions, user: userEvent.setup() };
  }

  it('the new request offers the common requests of the project first', async () => {
    const { workActions } = renderDialog();
    const common = await screen.findByRole('region', { name: 'Pedidos comuns' });
    expect(workActions).toHaveBeenCalledWith('p1');
    expect(
      within(common)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Implementar', 'Tirar uma dúvida']);
    expect(screen.getByText('Ou escreva do seu jeito:')).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Pedido' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Motor/ })).toBeNull();
  });

  it('a request asks only what its text needs, shows what will go, and sends on the click only', async () => {
    const { createRequest, user } = renderDialog();
    await user.click(await screen.findByRole('button', { name: 'Implementar' }));
    const form = screen.getByRole('form', { name: 'Implementar' });
    const send = within(form).getByRole('button', { name: 'Enviar pedido' });
    expect(send).toBeDisabled();
    expect(within(form).queryByRole('textbox', { name: /Endereço do card/ })).toBeNull();
    await user.type(within(form).getByRole('textbox', { name: /Chave do card/ }), 'LOJA-27');
    await user.type(within(form).getByRole('textbox', { name: /Título/ }), 'Desconto no carrinho');
    await user.type(
      within(form).getByRole('textbox', { name: /Mais detalhes/ }),
      'Só no checkout.',
    );
    expect(within(form).getByLabelText('O que vai para o agente')).toHaveTextContent(
      '/implement LOJA-27 Desconto no carrinho Só no checkout.',
    );
    expect(createRequest).not.toHaveBeenCalled();
    await user.click(send);
    expect(createRequest).toHaveBeenCalledWith({
      projectId: 'p1',
      text: '/implement LOJA-27 Desconto no carrinho\n\nSó no checkout.',
      target: { kind: 'new' },
      attachments: [],
    });
  });

  it('a request without blanks to fill goes to the agent of the project, and "Voltar" goes back to the list', async () => {
    const { createRequest, user } = renderDialog();
    await user.click(await screen.findByRole('button', { name: 'Tirar uma dúvida' }));
    await user.click(screen.getByRole('button', { name: 'Voltar' }));
    await user.click(screen.getByRole('button', { name: 'Tirar uma dúvida' }));
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }));
    expect(createRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'Tenho uma dúvida sobre o projeto.',
        target: { kind: 'main' },
      }),
    );
  });

  it('a project without declared requests leaves the free text alone', async () => {
    const { workActions } = renderDialog({ declared: false, actions: [], problems: [] });
    await vi.waitFor(() => {
      expect(workActions).toHaveBeenCalled();
    });
    expect(screen.queryByRole('region', { name: 'Pedidos comuns' })).toBeNull();
    expect(screen.queryByText('Ou escreva do seu jeito:')).toBeNull();
  });

  it('in a session the common requests go to that session', async () => {
    const createRequest = vi
      .fn<ApiClient['createRequest']>()
      .mockResolvedValue({ requestId: 'r1', sessionId: 's1' });
    renderWithPanel(<GuidedSessionRequests projectId="p1" sessionId="s1" />, {
      store: guidedStore(),
      client: fakeClient({ createRequest, workActions: () => Promise.resolve(DECLARED) }),
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Tirar uma dúvida' }));
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }));
    expect(createRequest).toHaveBeenCalledWith(
      expect.objectContaining({ target: { kind: 'session', sessionId: 's1' } }),
    );
    await vi.waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });
});

describe('common requests in a session on a phone', () => {
  afterEach(() => {
    restoreViewport();
  });

  it('fold into one button that opens the list', async () => {
    stubViewportNarrowerThan('sm', 'shell', 'panel');
    renderWithPanel(<GuidedSessionRequests projectId="p1" sessionId="s1" />, {
      store: guidedStore(),
      client: fakeClient({ workActions: () => Promise.resolve(DECLARED) }),
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Pedidos comuns' }));
    await user.click(screen.getByRole('menuitem', { name: 'Implementar' }));
    expect(screen.getByRole('form', { name: 'Implementar' })).toBeVisible();
  });
});

describe('turning the guided mode on', () => {
  it('is a choice of the settings, saved alone', async () => {
    const updateSettings = vi
      .fn<ApiClient['updateSettings']>()
      .mockImplementation((body) => Promise.resolve({ ...emptyWorkspace().settings, ...body }));
    renderWithPanel(<SettingsForm />, {
      store: guidedStore(shopStarted, false),
      client: fakeClient({ updateSettings }),
    });
    await userEvent.setup().click(screen.getByRole('checkbox', { name: /^Modo guiado/ }));
    expect(updateSettings).toHaveBeenCalledWith({ interfaceMode: 'guided' });
  });
});
