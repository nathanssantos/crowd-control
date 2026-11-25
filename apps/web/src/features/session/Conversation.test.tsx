import { type DomainEvent, type EngineActivity, ESTIMATE_TOOL } from '@crowd-control/protocol';
import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  agentSpawned,
  assistantSaid,
  toolFinished,
  toolStarted,
  transcriptOf,
} from '../../testing/events.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { envelopes, FIXTURE_TIME } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { Conversation } from './Conversation.tsx';

function renderConversation(...events: Parameters<typeof transcriptOf>[0]) {
  renderWithPanel(<Conversation transcript={transcriptOf(events)} />);
  return userEvent.setup();
}

describe('conversation of a session', () => {
  it('a conversation without items says that it will appear', () => {
    renderConversation();
    expect(
      screen.getByText('A conversa aparece aqui quando o agente começar.'),
    ).toBeInTheDocument();
  });

  it('a user message shows its text and its image, which opens larger', async () => {
    const user = renderConversation({
      type: 'message.user',
      payload: {
        sessionId: 's1',
        messageId: 'm1',
        requestId: null,
        text: 'Finish this',
        attachments: [{ id: 'att1', name: 'print.png', mediaType: 'image/png', size: 10 }],
      },
    });
    expect(screen.getByText('Finish this')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ver print.png maior' }));
    const dialog = screen.getByRole('dialog', { name: 'print.png' });
    expect(within(dialog).getByRole('img', { name: 'print.png' })).toHaveAttribute(
      'src',
      '/api/attachments/att1',
    );
  });

  it('an attachment that is not an image shows only its name', () => {
    renderConversation({
      type: 'message.user',
      payload: {
        sessionId: 's1',
        messageId: 'm1',
        requestId: null,
        text: '',
        attachments: [{ id: 'att1', name: 'build.log', mediaType: 'text/plain', size: 10 }],
      },
    });
    expect(screen.getByText('build.log')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ver build.log maior' })).toBeNull();
  });

  it('assistant text is rendered as markdown', () => {
    renderConversation(assistantSaid('m1', 'The review is **ready**.'));
    expect(screen.getByText('ready').tagName).toBe('STRONG');
  });

  it('thinking stays collapsed until it is opened', async () => {
    const user = renderConversation({
      type: 'message.assistant',
      payload: {
        sessionId: 's1',
        messageId: 'm1',
        agentToolUseId: null,
        kind: 'thinking',
        text: 'The print talks about review 12.',
      },
    });
    expect(screen.queryByText('The print talks about review 12.')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Raciocínio' }));
    expect(screen.getByText('The print talks about review 12.')).toBeInTheDocument();
  });

  it('a tool row opens to the meaningful part and keeps raw input and output behind details', async () => {
    const user = renderConversation(
      toolStarted('t1', 'Bash', { command: 'gh pr view 12' }),
      toolFinished('t1', 'state: draft'),
    );
    const row = screen.getByRole('button', { name: /gh pr view 12/ });
    expect(screen.queryByText('state: draft')).toBeNull();
    await user.click(row);
    expect(screen.getByText('state: draft')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Entrada' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Ver detalhes' }));
    expect(screen.getByRole('group', { name: 'Entrada' })).toHaveTextContent(
      '"command": "gh pr view 12"',
    );
    expect(screen.getByRole('group', { name: 'Saída' })).toHaveTextContent('state: draft');
    expect(screen.queryByText('Saída cortada.')).toBeNull();
  });

  it('a running tool says that it is running and has no output yet', async () => {
    const user = renderConversation(toolStarted('t1', 'Bash', { command: 'sleep 5' }));
    const row = screen.getByRole('button', { name: /sleep 5/ });
    expect(within(row).getByText('Rodando')).toBeInTheDocument();
    await user.click(row);
    await user.click(screen.getByRole('button', { name: 'Ver detalhes' }));
    expect(screen.getByRole('group', { name: 'Entrada' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Saída' })).toBeNull();
  });

  it('a failed tool is marked with text', () => {
    renderConversation(
      toolStarted('t1', 'Bash', { command: 'gh pr merge 12' }),
      toolFinished('t1', 'not allowed', { isError: true }),
    );
    expect(
      within(screen.getByRole('button', { name: /gh pr merge 12/ })).getByText('Falhou'),
    ).toBeInTheDocument();
  });

  it('a truncated output says that it was cut', async () => {
    const user = renderConversation(
      toolStarted('t1', 'Bash', { command: 'cat big.log' }),
      toolFinished('t1', 'first lines', { truncated: true }),
    );
    await user.click(screen.getByRole('button', { name: /cat big\.log/ }));
    await user.click(screen.getByRole('button', { name: 'Ver detalhes' }));
    expect(screen.getByText('Saída cortada.')).toBeInTheDocument();
  });

  it('a tool that printed nothing says so', async () => {
    const user = renderConversation(
      toolStarted('t1', 'Bash', { command: 'true' }),
      toolFinished('t1', ''),
    );
    await user.click(screen.getByRole('button', { name: /^true/ }));
    await user.click(screen.getByRole('button', { name: 'Ver detalhes' }));
    expect(screen.getByRole('group', { name: 'Saída' })).toHaveTextContent('Sem saída.');
  });

  it('what a subagent did stays inside its Agent row, hidden until the row is opened', async () => {
    const user = renderConversation(
      toolStarted('agent-a', 'Agent', { description: 'Check the reviewers' }),
      agentSpawned('ag1', 'agent-a'),
      toolStarted('a1', 'Bash', { command: 'gh pr view 12 --comments' }, 'agent-a'),
      assistantSaid('m1', 'Both reviewers closed.', 'agent-a'),
    );
    const row = screen.getByRole('button', { name: /Check the reviewers/ });
    expect(within(row).getByText('Rodando')).toBeInTheDocument();
    expect(screen.queryByText('Both reviewers closed.')).toBeNull();
    await user.click(row);
    const activity = screen.getByRole('region', { name: 'O que o subagente fez' });
    expect(within(activity).getByText('Both reviewers closed.')).toBeInTheDocument();
    expect(
      within(activity).getByRole('button', { name: /gh pr view 12 --comments/ }),
    ).toBeInTheDocument();
  });

  it('the Agent row shows the status the subagent finished with', () => {
    renderConversation(
      toolStarted('agent-a', 'Agent', { description: 'Check the reviewers' }),
      agentSpawned('ag1', 'agent-a'),
      {
        type: 'agent.finished',
        payload: { sessionId: 's1', agentId: 'ag1', status: 'failed', summary: 'timed out' },
      },
    );
    expect(
      within(screen.getByRole('button', { name: /Check the reviewers/ })).getByText('Falhou'),
    ).toBeInTheDocument();
  });

  it('a subagent that did nothing yet says so when its row is opened', async () => {
    const user = renderConversation(
      toolStarted('agent-a', 'Agent', { description: 'Check the gate' }),
      agentSpawned('ag1', 'agent-a'),
    );
    await user.click(screen.getByRole('button', { name: /Check the gate/ }));
    expect(screen.getByText('Nenhum passo do subagente ainda.')).toBeInTheDocument();
  });

  it('a finished turn shows its duration and its cost', () => {
    renderConversation({
      type: 'turn.finished',
      payload: {
        sessionId: 's1',
        outcome: 'success',
        isError: false,
        result: '',
        costUsd: 0.42,
        durationMs: 134000,
        turns: 3,
        inputTokens: 1,
        outputTokens: 1,
      },
    });
    expect(screen.getByText(/Turno concluído/)).toHaveTextContent('2 min 14 s');
    expect(screen.getByText(/Turno concluído/)).toHaveTextContent('US$ 0,42');
  });

  it('a turn that ended in error says so and shows what the engine reported', () => {
    renderConversation({
      type: 'turn.finished',
      payload: {
        sessionId: 's1',
        outcome: 'error_during_execution',
        isError: true,
        result: 'The model stopped answering.',
        costUsd: 0,
        durationMs: 1000,
        turns: 1,
        inputTokens: 1,
        outputTokens: 1,
      },
    });
    expect(screen.getByText('O turno terminou com erro')).toBeInTheDocument();
    expect(screen.getByText('The model stopped answering.')).toBeInTheDocument();
  });

  it('a compacted context shows a notice', () => {
    renderConversation({
      type: 'session.context_compacted',
      payload: { sessionId: 's1', trigger: 'auto' },
    });
    expect(screen.getByText('O contexto encheu e foi resumido.')).toBeInTheDocument();
  });

  it('a failed session shows the notice with the message of the failure', () => {
    renderConversation({
      type: 'session.failed',
      payload: { sessionId: 's1', message: 'The process exited with code 1.' },
    });
    expect(screen.getByText('A sessão falhou.')).toBeInTheDocument();
    expect(screen.getByText('The process exited with code 1.')).toBeInTheDocument();
  });

  it('a rate limit warning says when the limit renews', () => {
    renderConversation({
      type: 'usage.rate_limited',
      payload: { sessionId: 's1', status: 'allowed_warning', resetsAt: '2026-11-25T15:30:00' },
    });
    expect(screen.getByText(/O limite de uso está perto\. Renova em 15:30\./)).toBeInTheDocument();
  });

  it('a rate limit warning without a time shows only the warning', () => {
    renderConversation({
      type: 'usage.rate_limited',
      payload: { sessionId: 's1', status: 'rejected', resetsAt: null },
    });
    expect(screen.getByText('O limite de uso está perto.')).toBeInTheDocument();
  });

  it('away from the end a button offers to go back to it, and going back hides the button', async () => {
    const user = renderConversation(assistantSaid('m1', 'A long answer.'));
    const viewport = screen.getByRole('region', { name: 'Conversa' });
    Object.defineProperty(viewport, 'scrollHeight', { value: 2000, configurable: true });
    Object.defineProperty(viewport, 'clientHeight', { value: 400, configurable: true });
    expect(screen.queryByRole('button', { name: 'Ir para o fim' })).toBeNull();
    viewport.scrollTop = 300;
    fireEvent.scroll(viewport);
    await user.click(screen.getByRole('button', { name: 'Ir para o fim' }));
    expect(viewport.scrollTop).toBe(2000);
    expect(screen.queryByRole('button', { name: 'Ir para o fim' })).toBeNull();
  });

  it('close enough to the end no button is offered', () => {
    renderConversation(assistantSaid('m1', 'A long answer.'));
    const viewport = screen.getByRole('region', { name: 'Conversa' });
    Object.defineProperty(viewport, 'scrollHeight', { value: 2000, configurable: true });
    Object.defineProperty(viewport, 'clientHeight', { value: 400, configurable: true });
    viewport.scrollTop = 1580;
    fireEvent.scroll(viewport);
    expect(screen.queryByRole('button', { name: 'Ir para o fim' })).toBeNull();
  });

  it('a finished tool shows how long it took', () => {
    renderConversation(
      toolStarted('t1', 'Bash', { command: 'pnpm test' }),
      toolFinished('t1', 'ok'),
    );
    expect(screen.getByRole('button', { name: /pnpm test/ })).toHaveTextContent('1 s');
  });

  it('a failed tool shows what it printed without opening the details', async () => {
    const user = renderConversation(
      toolStarted('t1', 'Bash', { command: 'gh pr merge 12' }),
      toolFinished('t1', 'not allowed', { isError: true }),
    );
    await user.click(screen.getByRole('button', { name: /gh pr merge 12/ }));
    expect(screen.getByText('not allowed')).toBeInTheDocument();
  });

  it('an edit opens to the file and the lines that leave and enter', async () => {
    const user = renderConversation(
      toolStarted('t1', 'Edit', {
        file_path: 'src/cart.ts',
        old_string: 'const total = 0;',
        new_string: 'const total = sum(items);',
      }),
      toolFinished('t1', 'edited'),
    );
    await user.click(screen.getByRole('button', { name: /src\/cart\.ts/ }));
    expect(screen.getByText('Sai')).toBeInTheDocument();
    expect(screen.getByText('const total = 0;')).toBeInTheDocument();
    expect(screen.getByText('Entra')).toBeInTheDocument();
    expect(screen.getByText('const total = sum(items);')).toBeInTheDocument();
  });

  it('tool calls in a row fold into one group that shows only the last one', async () => {
    const user = renderConversation(
      toolStarted('t1', 'Bash', { command: 'first command' }),
      toolFinished('t1', ''),
      toolStarted('t2', 'Read', { file_path: 'second-file.ts' }),
      toolFinished('t2', '', { isError: true }),
      toolStarted('t3', 'Bash', { command: 'last command' }),
    );
    const group = screen.getByRole('button', { name: /3 ações/ });
    expect(group).toHaveTextContent('1 falhou');
    expect(screen.getByRole('button', { name: /last command/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /first command/ })).toBeNull();
    await user.click(group);
    expect(screen.getByRole('button', { name: /first command/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /second-file\.ts/ })).toBeInTheDocument();
  });

  it('text between two tool calls keeps them out of a group', () => {
    renderConversation(
      toolStarted('t1', 'Bash', { command: 'first command' }),
      assistantSaid('m1', 'Now the second.'),
      toolStarted('t2', 'Bash', { command: 'second command' }),
    );
    expect(screen.queryByRole('button', { name: /ações/ })).toBeNull();
    expect(screen.getByRole('button', { name: /first command/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /second command/ })).toBeInTheDocument();
  });

  it('a subagent block is never folded into a group and shows the name and the model', () => {
    renderConversation(
      toolStarted('t1', 'Bash', { command: 'first command' }),
      toolStarted('agent-a', 'Agent', { description: 'Check the reviewers' }),
      agentSpawned('ag1', 'agent-a'),
      toolStarted('t2', 'Bash', { command: 'second command' }),
    );
    expect(screen.queryByRole('button', { name: /ações/ })).toBeNull();
    const block = screen.getByRole('button', { name: /Check the reviewers/ });
    expect(block).toHaveTextContent('code-review 1');
    expect(block).toHaveTextContent('model-x');
    expect(block).not.toHaveTextContent('esforço');
  });

  it('an interrupted turn reads as interrupted and not as an error', () => {
    renderConversation({
      type: 'turn.finished',
      payload: {
        sessionId: 's1',
        outcome: 'interrupted',
        isError: false,
        result: '',
        costUsd: 0.1,
        durationMs: 5000,
        turns: 1,
        inputTokens: 1,
        outputTokens: 1,
      },
    });
    expect(screen.getByText(/Interrompido/)).toHaveTextContent('5 s');
    expect(screen.queryByText(/Turno concluído/)).toBeNull();
    expect(screen.queryByText('O turno terminou com erro')).toBeNull();
  });
});

describe('waiting row of a working session', () => {
  it('says that the agent is thinking, with the time since the last event', async () => {
    vi.useFakeTimers({ now: new Date('2026-11-25T12:00:42.000Z') });
    renderWithPanel(
      <Conversation
        transcript={transcriptOf([assistantSaid('m1', 'On it.')])}
        workingSince="2026-11-25T12:00:00.000Z"
      />,
    );
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(screen.getByRole('status')).toHaveTextContent('Pensando…');
    expect(screen.getByText('43 s')).toBeInTheDocument();
    vi.useRealTimers();
  });

  it('names the tool that is running instead of saying it thinks', () => {
    renderWithPanel(
      <Conversation
        transcript={transcriptOf([toolStarted('t1', 'Bash', { command: 'sleep 60' })])}
        workingSince="2026-11-25T12:00:00.000Z"
      />,
    );
    expect(screen.queryByText('Pensando…')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Rodando Bash');
  });

  it('stays out when the session is not working', () => {
    renderWithPanel(<Conversation transcript={transcriptOf([assistantSaid('m1', 'Done.')])} />);
    expect(screen.queryByText('Pensando…')).toBeNull();
  });
});

function noticed(
  code: Extract<DomainEvent, { type: 'session.notice' }>['payload']['code'],
  level: 'info' | 'warning' | 'error',
  text: string,
): DomainEvent {
  return { type: 'session.notice', payload: { sessionId: 's1', code, level, text } };
}

describe('notices of the engine in the conversation', () => {
  it('an imported history says how many of the messages are shown', () => {
    renderConversation(noticed('history_imported', 'info', '300/650'));
    expect(
      screen.getByText('Mostrando as últimas 300 de 650 mensagens desta conversa.'),
    ).toBeInTheDocument();
  });

  it('a history imported whole says that all of it is shown', () => {
    renderConversation(noticed('history_imported', 'info', '12/12'));
    expect(screen.getByText('Mostrando todas as mensagens desta conversa.')).toBeInTheDocument();
  });

  it('an imported history without the counts still says it was imported', () => {
    renderConversation(noticed('history_imported', 'info', ''));
    expect(screen.getByText('O histórico desta conversa foi importado.')).toBeInTheDocument();
  });

  it('a model swap names the two models', () => {
    renderConversation(noticed('model_fallback', 'warning', 'opus → sonnet'));
    expect(screen.getByText('O modelo foi trocado: opus → sonnet')).toBeInTheDocument();
  });

  it('recalled memories are counted, one in the singular', () => {
    renderConversation(
      noticed('memory_recalled', 'info', '2'),
      noticed('memory_recalled', 'info', '1'),
    );
    expect(screen.getByText('O agente consultou 2 memórias')).toBeInTheDocument();
    expect(screen.getByText('O agente consultou 1 memória')).toBeInTheDocument();
  });

  it('a mode the engine did not take says which mode, by its label', () => {
    renderConversation(noticed('mode_not_applied', 'warning', 'auto'));
    expect(
      screen.getByText(
        'O motor não aplicou o modo pedido (Automático). O seletor mostra o modo em vigor.',
      ),
    ).toBeInTheDocument();
  });

  it.each([
    ['model_refusal', 'O modelo recusou o pedido.'],
    ['compaction_failed', 'Não deu para resumir o contexto.'],
    ['command_output', 'Saída de um comando do Claude Code'],
    ['engine_message', 'Aviso do Claude Code'],
  ] as const)('a %s notice has its sentence and shows what the engine said', (code, sentence) => {
    renderConversation(noticed(code, 'error', 'what the engine said'));
    expect(screen.getByText(sentence)).toBeInTheDocument();
    expect(screen.getByText('what the engine said')).toBeInTheDocument();
  });
});

function renderLive(options: {
  events?: DomainEvent[];
  activity?: EngineActivity[];
  text?: string[];
  workingSince?: string | null;
}) {
  const store = createPanelStore();
  for (const activity of options.activity ?? []) {
    store
      .getState()
      .applyLive({ live: 'activity', sessionId: 's1', agentToolUseId: null, activity }, 0);
  }
  for (const text of options.text ?? []) {
    store
      .getState()
      .applyLive({ live: 'text', sessionId: 's1', agentToolUseId: null, kind: 'text', text }, 0);
  }
  renderWithPanel(
    <Conversation
      transcript={transcriptOf(options.events ?? [])}
      workingSince={options.workingSince ?? '2026-11-25T12:00:00.000Z'}
    />,
    { store },
  );
  return store;
}

describe('what the engine is doing now', () => {
  it('the text the agent is still writing shows as the last message', () => {
    renderLive({
      events: [assistantSaid('m1', 'First answer.')],
      text: ['Writing the ', 'summary'],
    });
    const writing = screen.getByRole('region', { name: 'O agente está escrevendo' });
    expect(writing).toHaveTextContent('Writing the summary');
    expect(
      screen.getByText('First answer.').compareDocumentPosition(writing) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('the text in progress leaves when the final message arrives', () => {
    const store = renderLive({ text: ['Writing the summary'] });
    const [finalMessage] = envelopes([assistantSaid('m1', 'The summary.')]);
    if (!finalMessage) throw new Error('fixture without the message');
    act(() => {
      store.getState().applyEvent(finalMessage);
    });
    expect(screen.queryByRole('region', { name: 'O agente está escrevendo' })).toBeNull();
  });

  it('the tail of a message that arrives after it does not show the message twice', () => {
    const store = renderLive({ text: ['Writing the '] });
    const [finalMessage] = envelopes([assistantSaid('m1', 'Writing the summary.')]);
    if (!finalMessage) throw new Error('fixture without the message');
    act(() => {
      store.getState().applyEvent(finalMessage);
      store
        .getState()
        .applyLive(
          { live: 'text', sessionId: 's1', agentToolUseId: null, kind: 'text', text: 'summary.' },
          0,
        );
    });
    expect(screen.queryByRole('region', { name: 'O agente está escrevendo' })).toBeNull();
  });

  it('a panel tool that runs is not told as the work of the moment', () => {
    renderWithPanel(
      <Conversation
        transcript={transcriptOf([toolStarted('t1', ESTIMATE_TOOL, { minutes: 20 })])}
        workingSince={FIXTURE_TIME}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Pensando…');
    expect(screen.queryByText(/mcp__/)).toBeNull();
  });

  it('the status line says what the engine does instead of only thinking', () => {
    renderLive({ activity: [{ kind: 'requesting' }] });
    expect(screen.getByRole('status')).toHaveTextContent('Chamando o modelo…');
    expect(screen.queryByText('Pensando…')).toBeNull();
  });

  it('a retry is told with the error and the attempt', () => {
    renderLive({
      activity: [
        { kind: 'api_retry', attempt: 2, maxRetries: 10, retryDelayMs: 4000, status: 529 },
      ],
    });
    expect(screen.getByRole('status')).toHaveTextContent(
      'A chamada falhou (erro 529). Tentando de novo em 4 s, tentativa 2 de 10',
    );
  });

  it('a compaction is also announced across the top while it lasts', () => {
    const store = renderLive({ activity: [{ kind: 'compacting', phase: 'started' }] });
    expect(
      screen.getByText('Compactando o contexto. O agente fica parado enquanto isso.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Compactando o contexto…');
    act(() => {
      store.getState().applyLive(
        {
          live: 'activity',
          sessionId: 's1',
          agentToolUseId: null,
          activity: { kind: 'compacting', phase: 'finished' },
        },
        0,
      );
    });
    expect(
      screen.queryByText('Compactando o contexto. O agente fica parado enquanto isso.'),
    ).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Pensando…');
  });

  it('a running tool row shows the seconds the engine reported for it', () => {
    renderLive({
      events: [toolStarted('t1', 'Bash', { command: 'sleep 60' })],
      activity: [{ kind: 'tool_progress', toolUseId: 't1', toolName: 'Bash', elapsedSeconds: 35 }],
    });
    expect(screen.getByRole('button', { name: /sleep 60/ })).toHaveTextContent('35 s');
    expect(screen.getByRole('status')).toHaveTextContent('Rodando Bash');
    const words = screen.getByText('Rodando Bash há');
    expect(words.parentElement).toHaveTextContent(/^Rodando Bash há35 s$/);
  });

  it.each([
    ['thinking', { kind: 'thinking', tokens: 1240 }, 'Pensando…'],
    [
      'a tool',
      { kind: 'tool_progress', toolUseId: 't1', toolName: 'Bash', elapsedSeconds: 35 },
      'Rodando Bash há',
    ],
    ['a compaction', { kind: 'compacting', phase: 'started' }, 'Compactando o contexto…'],
    [
      'a retry',
      { kind: 'api_retry', attempt: 2, maxRetries: 10, retryDelayMs: 4000, status: 529 },
      'A chamada falhou (erro 529). Tentando de novo em',
    ],
  ] as const)('%s shines in its words, and its figures stay plain', (_case, activity, words) => {
    renderLive({ activity: [activity] });
    const [shining, ...plain] = [
      ...(screen
        .getAllByText(words)
        .find((element) => element.closest('[aria-hidden="true"]') !== null)?.parentElement
        ?.children ?? []),
    ];
    expect(shining).toHaveTextContent(words);
    expect(shining).toHaveClass('text-shimmer');
    expect(shining).not.toHaveTextContent(/35 s|1,2|tentativa/);
    for (const figures of plain) {
      expect(figures).toHaveClass('tabular-nums');
      expect(figures).not.toHaveClass('text-shimmer');
    }
  });

  it('a notice of the engine does not shine: it is not work', () => {
    renderLive({
      activity: [{ kind: 'notification', text: 'A new version is out', priority: 'low' }],
    });
    for (const element of screen.getAllByText('A new version is out')) {
      expect(element).not.toHaveClass('text-shimmer');
    }
  });

  it('the activity of another session is not shown here', () => {
    const store = createPanelStore();
    store.getState().applyLive(
      {
        live: 'activity',
        sessionId: 'another',
        agentToolUseId: null,
        activity: { kind: 'requesting' },
      },
      0,
    );
    renderWithPanel(<Conversation transcript={transcriptOf([])} workingSince={null} />, { store });
    expect(screen.queryByRole('status')).toBeNull();
  });
});
