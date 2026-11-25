import { emptyWorkspace } from '@crowd-control/core';
import type { DomainEvent } from '@crowd-control/protocol';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { createPanelStore } from '../../store/panelStore.ts';
import { agentSpawned, toolFinished, toolStarted } from '../../testing/events.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { attentionItem, envelopes, shopStarted } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { restoreViewport, stubViewportNarrowerThan } from '../../testing/viewport.ts';
import { SessionPage } from './SessionPage.tsx';

function userSaid(messageId: string, text: string): DomainEvent {
  return {
    type: 'message.user',
    payload: { sessionId: 's1', messageId, requestId: null, text, attachments: [] },
  };
}

function task(id: string, subject: string): DomainEvent[] {
  return [
    toolStarted(`create-${id}`, 'TaskCreate', { subject, description: '' }),
    toolFinished(`create-${id}`, '', { structured: { task: { id, subject } } }),
  ];
}

const worked: DomainEvent[] = [
  ...shopStarted,
  userSaid('m1', '/deliver the branch'),
  ...task('1', 'Leave the draft'),
  toolStarted('t-agent', 'Agent', { description: 'Check the review' }),
  agentSpawned('ag1', 't-agent'),
];

function renderSession(events: DomainEvent[]) {
  const history = envelopes(events);
  const store = createPanelStore();
  store.getState().seedWorkspace(emptyWorkspace());
  for (const event of history) store.getState().applyEvent(event);
  renderWithPanel(<SessionPage />, {
    client: fakeClient({ sessionEvents: () => Promise.resolve(history) }),
    store,
    path: '/sessions/s1',
    routePattern: '/sessions/:sessionId',
  });
  return userEvent.setup();
}

async function openFlow(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('tab', { name: 'Fluxo' }));
  return screen.getByRole('tabpanel', { name: 'Fluxo' });
}

afterEach(() => {
  restoreViewport();
  window.localStorage.clear();
});

describe('flow of a session', () => {
  it('the session has two views, and it opens on the conversation', async () => {
    renderSession(worked);
    const views = await screen.findByRole('tablist', { name: 'Visão da sessão' });
    expect(within(views).getByRole('tab', { name: 'Conversa' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(within(views).getByRole('tab', { name: 'Fluxo' })).toHaveAttribute(
      'aria-selected',
      'false',
    );
    expect(screen.getByRole('tabpanel', { name: 'Conversa' })).toBeInTheDocument();
  });

  it('the flow draws the skill, the step and the subagent, each a button with its state', async () => {
    const user = renderSession(worked);
    const flow = await openFlow(user);
    const graph = within(flow).getByRole('group', { name: 'Fluxo da sessão' });
    expect(within(graph).getByRole('button', { name: '/deliver, rodando' })).toBeInTheDocument();
    expect(
      within(graph).getByRole('button', { name: 'Leave the draft, pode começar' }),
    ).toBeInTheDocument();
    expect(within(graph).getByRole('button', { name: 'work of ag1, rodando' })).toBeInTheDocument();
  });

  it('the flow says in one line how the work stands', async () => {
    const user = renderSession(worked);
    const flow = await openFlow(user);
    expect(within(flow).getByText('0 de 3 concluídos · 2 rodando · 1 pode começar')).toBeVisible();
  });

  it('the header carries the same line, and it opens the flow', async () => {
    const user = renderSession(worked);
    await user.click(
      await screen.findByRole('button', {
        name: 'Fluxo: 0 de 3 concluídos · 2 rodando · 1 pode começar',
      }),
    );
    expect(screen.getByRole('tab', { name: 'Fluxo' })).toHaveAttribute('aria-selected', 'true');
  });

  it('an agent that was interrupted counts in the line, and says so in the flow', async () => {
    const user = renderSession([
      ...worked,
      {
        type: 'agent.finished',
        payload: { sessionId: 's1', agentId: 'ag1', status: 'stopped', summary: '' },
      },
    ]);
    const flow = await openFlow(user);
    expect(
      within(flow).getByText('0 de 3 concluídos · 1 rodando · 1 pode começar · 1 interrompido'),
    ).toBeVisible();
    expect(
      within(flow).getByRole('button', { name: 'work of ag1, interrompido' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: 'Fluxo: 0 de 3 concluídos · 1 rodando · 1 pode começar · 1 interrompido',
      }),
    ).toBeInTheDocument();
  });

  it('what waits for the person and the composer stay under the flow', async () => {
    const user = renderSession([
      ...worked,
      { type: 'attention.raised', payload: { item: attentionItem() } },
    ]);
    await openFlow(user);
    expect(screen.getByRole('article', { name: 'Leave draft' })).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Mensagem para o agente' })).toBeVisible();
  });

  it('a session whose lead waits shows the running skill as waiting', async () => {
    const user = renderSession([
      ...shopStarted,
      userSaid('m1', '/deliver the branch'),
      { type: 'attention.raised', payload: { item: attentionItem() } },
    ]);
    const flow = await openFlow(user);
    expect(within(flow).getByRole('button', { name: '/deliver, espera você' })).toBeInTheDocument();
  });

  it('picking a subagent opens the agents of the side panel on that agent', async () => {
    const user = renderSession(worked);
    const flow = await openFlow(user);
    await user.click(within(flow).getByRole('button', { name: 'work of ag1, rodando' }));
    const panel = screen.getByRole('complementary', { name: 'Painel da sessão' });
    expect(within(panel).getByRole('tab', { name: 'Agentes' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(document.activeElement).toHaveTextContent('work of ag1');
    expect(panel.contains(document.activeElement)).toBe(true);
  });

  it('picking a skill goes back to the conversation, on the message that called it', async () => {
    const user = renderSession(worked);
    const flow = await openFlow(user);
    await user.click(within(flow).getByRole('button', { name: '/deliver, rodando' }));
    expect(screen.getByRole('tab', { name: 'Conversa' })).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toHaveTextContent('/deliver the branch');
    expect(document.activeElement).not.toHaveTextContent('Leave the draft');
  });

  it('picking a skill the agent called goes to the group of actions that holds the call', async () => {
    const user = renderSession([
      ...shopStarted,
      userSaid('m1', 'Finish it'),
      toolStarted('t-skill', 'Skill', { skill: 'deliver' }),
      toolFinished('t-skill', 'ok'),
      toolStarted('t-read', 'Read', { file_path: 'README.md' }),
      toolFinished('t-read', 'text'),
    ]);
    const flow = await openFlow(user);
    await user.click(within(flow).getByRole('button', { name: /^\/deliver, / }));
    expect(screen.getByRole('tab', { name: 'Conversa' })).toHaveAttribute('aria-selected', 'true');
    const conversation = screen.getByRole('region', { name: 'Conversa' });
    expect(conversation.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(conversation);
    expect(document.activeElement).not.toHaveTextContent('Finish it');
  });

  it('picking a step of the task list opens the steps of the side panel', async () => {
    const user = renderSession(worked);
    const panel = await screen.findByRole('complementary', { name: 'Painel da sessão' });
    await user.click(within(panel).getByRole('tab', { name: 'Detalhes' }));
    const flow = await openFlow(user);
    await user.click(within(flow).getByRole('button', { name: 'Leave the draft, pode começar' }));
    expect(screen.getByRole('tab', { name: 'Passos' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Fluxo' })).toHaveAttribute('aria-selected', 'true');
  });

  it('the flow reads as a list on request, lane by lane', async () => {
    const user = renderSession(worked);
    const flow = await openFlow(user);
    await user.click(within(flow).getByRole('radio', { name: 'Lista' }));
    const list = within(flow).getByRole('list', { name: 'Passos do fluxo' });
    expect(list).toHaveTextContent(
      /^Skills.*\/deliver.*Passos do agente.*Leave the draft.*Agentes/,
    );
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    expect(within(flow).queryByRole('group', { name: 'Fluxo da sessão' })).toBeNull();
  });

  it('on a narrow screen the flow is a list, with nothing to choose', async () => {
    stubViewportNarrowerThan('md', 'shell', 'lg', 'panel');
    const user = renderSession(worked);
    const flow = await openFlow(user);
    expect(within(flow).getByRole('list', { name: 'Passos do fluxo' })).toBeInTheDocument();
    expect(within(flow).queryByRole('radiogroup', { name: 'Apresentação' })).toBeNull();
  });

  it('on a narrow screen picking a subagent opens the panel as a dialog on the agents', async () => {
    stubViewportNarrowerThan('md', 'shell', 'lg', 'panel');
    const user = renderSession(worked);
    const flow = await openFlow(user);
    await user.click(within(flow).getByRole('button', { name: 'work of ag1' }));
    const dialog = screen.getByRole('dialog', { name: 'Painel da sessão' });
    expect(within(dialog).getByRole('tab', { name: 'Agentes' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('a session without steps says when the flow appears, and the header has no line', async () => {
    const user = renderSession([...shopStarted, userSaid('m1', 'Finish it')]);
    const flow = await openFlow(user);
    expect(
      within(flow).getByText(
        'Esta sessão ainda não tem passos. O fluxo aparece quando o agente chama uma skill, lança um subagente ou monta uma lista de tarefas.',
      ),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Fluxo: / })).toBeNull();
  });
});
