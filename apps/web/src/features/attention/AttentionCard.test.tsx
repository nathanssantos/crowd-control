import type { Question } from '@crowd-control/protocol';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { attentionItem } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { AttentionCard } from './AttentionCard.tsx';

const hours: Question = {
  question: 'How many hours?',
  header: 'Hours',
  multiSelect: false,
  options: [
    { label: '1 hour', description: 'Only the closing' },
    { label: '2 hours', description: '' },
    { label: '4 hours', description: '' },
  ],
};

const cards: Question = {
  question: 'Which cards?',
  header: 'Cards',
  multiSelect: true,
  options: [
    { label: 'Story', description: '' },
    { label: 'Front subtask', description: '' },
    { label: 'Back subtask', description: '' },
  ],
};

function resolvingClient() {
  const resolveAttention = vi.fn<ApiClient['resolveAttention']>().mockResolvedValue(undefined);
  return { resolveAttention, client: fakeClient({ resolveAttention }) };
}

function renderQuestions(questions: Question[]) {
  const { resolveAttention, client } = resolvingClient();
  const item = attentionItem({
    id: 'q1',
    kind: 'question',
    toolName: 'AskUserQuestion',
    title: 'Missing data',
    input: {},
    questions,
    canRemember: false,
  });
  renderWithPanel(<AttentionCard item={item} />, { client });
  return { resolveAttention, user: userEvent.setup() };
}

function renderPermission(overrides: Parameters<typeof attentionItem>[0] = {}) {
  const { resolveAttention, client } = resolvingClient();
  renderWithPanel(<AttentionCard item={attentionItem(overrides)} />, { client });
  return { resolveAttention, user: userEvent.setup() };
}

describe('attention card of a question', () => {
  it('a single choice answer maps the question text to the chosen label', async () => {
    const { resolveAttention, user } = renderQuestions([hours]);
    await user.click(screen.getByRole('radio', { name: '2 hours' }));
    await user.click(screen.getByRole('button', { name: 'Responder' }));
    expect(resolveAttention).toHaveBeenCalledWith('q1', {
      decision: 'allow',
      answers: { 'How many hours?': '2 hours' },
    });
  });

  it('a multiple choice answer maps the question text to every chosen label', async () => {
    const { resolveAttention, user } = renderQuestions([cards]);
    await user.click(screen.getByRole('checkbox', { name: 'Back subtask' }));
    await user.click(screen.getByRole('checkbox', { name: 'Story' }));
    await user.click(screen.getByRole('button', { name: 'Responder' }));
    expect(resolveAttention).toHaveBeenCalledWith('q1', {
      decision: 'allow',
      answers: { 'Which cards?': ['Story', 'Back subtask'] },
    });
  });

  it('another answer sends the typed text in place of a label', async () => {
    const { resolveAttention, user } = renderQuestions([hours, cards]);
    const hoursGroup = screen.getByRole('radiogroup', { name: 'How many hours?' });
    await user.click(within(hoursGroup).getByRole('radio', { name: 'Outra resposta' }));
    await user.type(within(hoursGroup).getByRole('textbox', { name: 'Sua resposta' }), '3 hours');
    const cardsGroup = screen.getByRole('group', { name: 'Which cards?' });
    await user.click(within(cardsGroup).getByRole('checkbox', { name: 'Story' }));
    await user.click(within(cardsGroup).getByRole('checkbox', { name: 'Outra resposta' }));
    await user.type(within(cardsGroup).getByRole('textbox', { name: 'Sua resposta' }), 'Epic');
    await user.click(screen.getByRole('button', { name: 'Responder' }));
    expect(resolveAttention).toHaveBeenCalledWith('q1', {
      decision: 'allow',
      answers: { 'How many hours?': '3 hours', 'Which cards?': ['Story', 'Epic'] },
    });
  });

  it('answering stays disabled until every question has an answer', async () => {
    const { user } = renderQuestions([hours, cards]);
    const answer = screen.getByRole('button', { name: 'Responder' });
    expect(answer).toBeDisabled();
    await user.click(screen.getByRole('radio', { name: '1 hour' }));
    expect(answer).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: 'Story' }));
    expect(answer).toBeEnabled();
  });

  it('another answer left blank keeps answering disabled', async () => {
    const { user } = renderQuestions([hours]);
    await user.click(screen.getByRole('radio', { name: 'Outra resposta' }));
    expect(screen.getByRole('button', { name: 'Responder' })).toBeDisabled();
  });

  it('declining to answer sends a denial', async () => {
    const { resolveAttention, user } = renderQuestions([hours]);
    await user.click(screen.getByRole('button', { name: 'Não responder' }));
    expect(resolveAttention).toHaveBeenCalledWith('q1', { decision: 'deny' });
  });

  it('each option shows its description', () => {
    renderQuestions([hours]);
    expect(screen.getByRole('radio', { name: '1 hour' })).toHaveAccessibleDescription(
      'Only the closing',
    );
  });

  it('a lone question says to choose an option while answering is disabled', async () => {
    const { user } = renderQuestions([hours]);
    const answer = screen.getByRole('button', { name: 'Responder' });
    expect(answer).toBeDisabled();
    expect(answer).toHaveAccessibleDescription('Escolha uma opção');
    await user.click(screen.getByRole('radio', { name: '2 hours' }));
    expect(answer).toBeEnabled();
    expect(answer).not.toHaveAccessibleDescription();
  });

  it('a lone question is neither counted nor numbered', () => {
    renderQuestions([hours]);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByText('1 de 1')).not.toBeInTheDocument();
  });

  it('several questions are counted, numbered, and say how many are left', async () => {
    const { user } = renderQuestions([hours, cards]);
    const answer = screen.getByRole('button', { name: 'Responder' });
    expect(screen.getByRole('status')).toHaveTextContent('2 perguntas · 0 de 2 respondidas');
    expect(screen.getByText('1 de 2')).toBeInTheDocument();
    expect(screen.getByText('2 de 2')).toBeInTheDocument();
    expect(answer).toHaveAccessibleDescription('Falta responder 2 perguntas');
    await user.click(screen.getByRole('radio', { name: '1 hour' }));
    expect(screen.getByRole('status')).toHaveTextContent('2 perguntas · 1 de 2 respondida');
    expect(answer).toHaveAccessibleDescription('Falta responder 1 pergunta');
    await user.click(screen.getByRole('checkbox', { name: 'Story' }));
    expect(screen.getByRole('status')).toHaveTextContent('2 perguntas · 2 de 2 respondidas');
    expect(answer).toBeEnabled();
  });

  it('the question names its options', () => {
    renderQuestions([hours, cards]);
    expect(screen.getByRole('radiogroup', { name: 'How many hours?' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Which cards?' })).toBeInTheDocument();
  });
});

describe('question that does not fit in the card', () => {
  const WHOLE_QUESTION = 'Ver a pergunta inteira';

  function measuring(sizes: { text: number; box: number; description: number }) {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        private readonly report: () => void;
        constructor(report: () => void) {
          this.report = report;
        }
        observe() {
          this.report();
        }
        disconnect() {
          return undefined;
        }
      },
    );
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(sizes.text);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(sizes.box);
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(sizes.description);
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('a question that fits offers nothing to open', () => {
    measuring({ text: 60, box: 60, description: 60 });
    renderQuestions([hours]);
    expect(screen.queryByRole('button', { name: WHOLE_QUESTION })).not.toBeInTheDocument();
  });

  it('a cut question opens whole and closes again', async () => {
    measuring({ text: 160, box: 80, description: 80 });
    const { user } = renderQuestions([hours]);
    const open = screen.getByRole('button', { name: WHOLE_QUESTION });
    expect(open).toHaveAttribute('aria-expanded', 'false');
    await user.click(open);
    const close = screen.getByRole('button', { name: 'Ver menos' });
    expect(close).toHaveAttribute('aria-expanded', 'true');
    await user.click(close);
    expect(screen.getByRole('button', { name: WHOLE_QUESTION })).toBeInTheDocument();
  });

  it('a cut description alone offers the whole text too', () => {
    measuring({ text: 20, box: 32, description: 64 });
    renderQuestions([hours]);
    expect(screen.getByRole('button', { name: WHOLE_QUESTION })).toBeInTheDocument();
  });

  it('each question of several opens on its own', async () => {
    measuring({ text: 160, box: 80, description: 80 });
    const { user } = renderQuestions([hours, cards]);
    const [first] = screen.getAllByRole('button', { name: WHOLE_QUESTION });
    if (first === undefined) throw new Error('no question to open');
    await user.click(first);
    expect(screen.getAllByRole('button', { name: 'Ver menos' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: WHOLE_QUESTION })).toHaveLength(1);
  });
});

describe('attention card of a permission', () => {
  it('allowing sends the approval', async () => {
    const { resolveAttention, user } = renderPermission();
    await user.click(screen.getByRole('button', { name: 'Permitir' }));
    expect(resolveAttention).toHaveBeenCalledWith('a1', { decision: 'allow' });
  });

  it('allowing always in the session sends remember', async () => {
    const { resolveAttention, user } = renderPermission();
    await user.click(screen.getByRole('button', { name: 'Permitir sempre nesta sessão' }));
    expect(resolveAttention).toHaveBeenCalledWith('a1', { decision: 'allow', remember: true });
  });

  it('allowing always is not offered when the permission cannot be remembered', () => {
    renderPermission({ canRemember: false });
    expect(screen.queryByRole('button', { name: 'Permitir sempre nesta sessão' })).toBeNull();
  });

  it('denying sends the typed reason', async () => {
    const { resolveAttention, user } = renderPermission();
    await user.click(screen.getByRole('button', { name: 'Negar' }));
    expect(resolveAttention).not.toHaveBeenCalled();
    await user.type(screen.getByRole('textbox', { name: 'Motivo (opcional)' }), 'Not yet');
    await user.click(screen.getByRole('button', { name: 'Confirmar que nega' }));
    expect(resolveAttention).toHaveBeenCalledWith('a1', { decision: 'deny', message: 'Not yet' });
  });

  it('denying without a reason sends no message', async () => {
    const { resolveAttention, user } = renderPermission();
    await user.click(screen.getByRole('button', { name: 'Negar' }));
    await user.click(screen.getByRole('button', { name: 'Confirmar que nega' }));
    expect(resolveAttention).toHaveBeenCalledWith('a1', { decision: 'deny' });
  });

  it('going back from the denial offers the approval again', async () => {
    const { user } = renderPermission();
    await user.click(screen.getByRole('button', { name: 'Negar' }));
    await user.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(screen.getByRole('button', { name: 'Permitir' })).toBeEnabled();
  });

  it('two clicks before the card renders again send one request', async () => {
    const { resolveAttention } = renderPermission();
    const allow = screen.getByRole('button', { name: 'Permitir' });
    act(() => {
      allow.click();
      allow.click();
    });
    await waitFor(() => {
      expect(screen.getByText('Resposta enviada.')).toBeInTheDocument();
    });
    expect(resolveAttention).toHaveBeenCalledTimes(1);
  });

  it('after the answer is accepted the buttons stay disabled', async () => {
    const { user } = renderPermission();
    await user.click(screen.getByRole('button', { name: 'Permitir' }));
    await screen.findByText('Resposta enviada.');
    expect(screen.getByRole('button', { name: 'Permitir' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Negar' })).toBeDisabled();
  });

  it('a permission that starts on decline focuses deny and Enter does not approve', async () => {
    const { resolveAttention, user } = renderPermission({ startsOnDecline: true });
    expect(screen.getByRole('button', { name: 'Negar' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(resolveAttention).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'Motivo (opcional)' })).toBeInTheDocument();
  });

  it('a permission that does not start on decline leaves the focus where it was', () => {
    renderPermission();
    expect(screen.getByRole('button', { name: 'Negar' })).not.toHaveFocus();
  });

  it('a failed answer shows the error and retry sends the same answer again', async () => {
    const resolveAttention = vi
      .fn<ApiClient['resolveAttention']>()
      .mockRejectedValueOnce(new ApiError(409, 'conflict', 'The session ended.'))
      .mockResolvedValue(undefined);
    renderWithPanel(<AttentionCard item={attentionItem()} />, {
      client: fakeClient({ resolveAttention }),
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Permitir sempre nesta sessão' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('A resposta não chegou ao serviço.');
    expect(alert).toHaveTextContent('The session ended.');
    await user.click(within(alert).getByRole('button', { name: 'Tentar de novo' }));
    await screen.findByText('Resposta enviada.');
    expect(resolveAttention).toHaveBeenLastCalledWith('a1', { decision: 'allow', remember: true });
    expect(resolveAttention).toHaveBeenCalledTimes(2);
  });

  it('a Bash permission shows the command that will run', () => {
    renderPermission();
    expect(screen.getByRole('group', { name: 'Comando que vai rodar' })).toHaveTextContent(
      'gh pr ready 12',
    );
  });

  it('an Edit permission shows the file that will change', () => {
    renderPermission({ toolName: 'Edit', input: { file_path: 'src/cart.ts', old_string: 'a' } });
    expect(screen.getByRole('group', { name: 'Arquivo que vai mudar' })).toHaveTextContent(
      'src/cart.ts',
    );
  });

  it('a permission of another tool shows the whole input', () => {
    renderPermission({ toolName: 'WebFetch', input: { url: 'https://example.test/page' } });
    expect(screen.getByRole('group', { name: 'O que a ferramenta recebe' })).toHaveTextContent(
      '"url": "https://example.test/page"',
    );
  });

  it.each([
    ['Bash', 'Rodar comando'],
    ['Write', 'Escrever arquivo'],
    ['Edit', 'Editar arquivo'],
    ['SomeNewTool', 'Usar uma ferramenta'],
  ])('a %s permission without title is named after what the tool does', (toolName, title) => {
    renderPermission({ title: '', toolName });
    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    expect(screen.getByRole('article', { name: title })).toBeInTheDocument();
  });

  it('a question without title still gets a heading', () => {
    renderQuestions([hours]);
    expect(screen.getByRole('heading', { name: 'Missing data' })).toBeInTheDocument();
  });

  it('a permission asked by the lead of the session names it with model and effort', () => {
    renderPermission({
      asker: { agentId: null, name: null, agentType: null, model: 'model-x', effort: 'xhigh' },
    });
    const card = screen.getByRole('article');
    expect(card).toHaveTextContent('Agente do projeto');
    expect(card).toHaveTextContent('model-x');
    expect(card).toHaveTextContent('esforço xhigh');
  });

  it('a permission asked by a subagent says who asks', () => {
    renderPermission({
      asker: {
        agentId: 'ag1',
        name: 'code-review 1',
        agentType: 'code-review',
        model: 'model-x',
        effort: null,
      },
    });
    const card = screen.getByRole('article');
    expect(card).toHaveTextContent('code-review 1');
    expect(card).toHaveTextContent('model-x');
    expect(card).not.toHaveTextContent('esforço');
  });

  it('the origin links to the session that asked', () => {
    renderPermission();
    expect(screen.getByRole('link', { name: 'Abrir a sessão' })).toHaveAttribute(
      'href',
      '/sessions/s1',
    );
  });

  it('typing in the reason and pressing Enter does not send the denial', () => {
    const { resolveAttention } = renderPermission();
    fireEvent.click(screen.getByRole('button', { name: 'Negar' }));
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Motivo (opcional)' }), { key: 'Enter' });
    expect(resolveAttention).not.toHaveBeenCalled();
  });
});

describe('reason of a request for permission', () => {
  it('shows why the agent asks, when it says something the description does not', () => {
    renderPermission({
      description: 'Takes review 12 out of draft.',
      reason: 'The review must leave the draft before the approval.',
    });
    const card = screen.getByRole('article', { name: 'Leave draft' });
    expect(card).toHaveTextContent(
      'Motivo do pedido: The review must leave the draft before the approval.',
    );
    expect(within(card).getByText('Takes review 12 out of draft.')).toBeInTheDocument();
  });

  it.each([
    ['is the description again', { description: 'Same words.', reason: ' Same words. ' }],
    ['is empty', { description: 'Something.', reason: '  ' }],
    ['did not come', { description: 'Something.', reason: null }],
  ])('a reason that %s adds no line', (_case, overrides) => {
    renderPermission(overrides);
    expect(screen.getByRole('article')).not.toHaveTextContent('Motivo do pedido');
  });

  it('an action the automatic mode blocked keeps its own explanation only', () => {
    renderPermission({
      origin: 'auto_denied',
      description: '[Git Destructive] Rewrites history.',
      reason: 'The classifier said no.',
      canRemember: false,
      startsOnDecline: true,
    });
    expect(screen.getByRole('article')).not.toHaveTextContent('Motivo do pedido');
  });
});

describe('attention card of an action the automatic mode blocked', () => {
  function renderBlocked(overrides: Parameters<typeof attentionItem>[0] = {}) {
    return renderPermission({
      origin: 'auto_denied',
      title: 'Run command',
      description: '[Git Destructive] Rewrites the history of a remote branch.',
      input: { command: 'git push --force' },
      canRemember: false,
      startsOnDecline: true,
      ...overrides,
    });
  }

  it('says that the automatic mode blocked it, with the reason and the exact command', () => {
    renderBlocked();
    const card = screen.getByRole('article', { name: 'O modo automático barrou esta ação' });
    expect(within(card).getByText('Ação barrada')).toBeInTheDocument();
    expect(
      within(card).getByText('[Git Destructive] Rewrites the history of a remote branch.'),
    ).toBeInTheDocument();
    expect(within(card).getByRole('group', { name: 'Comando barrado' })).toHaveTextContent(
      'git push --force',
    );
    expect(within(card).queryByText('Run command')).toBeNull();
  });

  it('a blocked edit shows the file', () => {
    renderBlocked({ toolName: 'Edit', input: { file_path: '.github/workflows/ci.yml' } });
    expect(screen.getByRole('group', { name: 'Arquivo barrado' })).toHaveTextContent(
      '.github/workflows/ci.yml',
    );
  });

  it('starts with the focus on keeping it blocked, so Enter never approves', async () => {
    const { resolveAttention, user } = renderBlocked();
    expect(screen.getByRole('button', { name: 'Manter barrado' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(resolveAttention).toHaveBeenCalledWith('a1', { decision: 'deny' });
    expect(resolveAttention).toHaveBeenCalledTimes(1);
  });

  it('authorizing sends the approval of that action only', async () => {
    const { resolveAttention, user } = renderBlocked();
    await user.click(screen.getByRole('button', { name: 'Autorizar e tentar de novo' }));
    expect(resolveAttention).toHaveBeenCalledWith('a1', { decision: 'allow' });
  });

  it('offers neither the usual answers nor the approval for the whole session', () => {
    renderBlocked({ canRemember: true });
    expect(screen.queryByRole('button', { name: 'Permitir' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Negar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Permitir sempre nesta sessão' })).toBeNull();
  });
});

describe('attention card asked for from the inbox', () => {
  it('takes the focus when asked, and again when asked again', () => {
    const { client } = resolvingClient();
    function AskedTwice() {
      const [request, setRequest] = useState('first');
      return (
        <>
          <AttentionCard item={attentionItem()} focusRequest={request} />
          <button
            onClick={() => {
              setRequest('second');
            }}
          >
            ask again
          </button>
        </>
      );
    }
    renderWithPanel(<AskedTwice />, { client });
    const card = screen.getByRole('article', { name: 'Leave draft' });
    expect(card).toHaveFocus();
    screen.getByRole('button', { name: 'Permitir' }).focus();
    expect(card).not.toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'ask again' }));
    expect(card).toHaveFocus();
  });

  it('nobody asked: the focus stays where it was', () => {
    renderPermission();
    expect(screen.getByRole('article', { name: 'Leave draft' })).not.toHaveFocus();
  });
});

describe('answer the agent recommends', () => {
  const recommended: Question = {
    question: 'How many hours?',
    header: '',
    multiSelect: false,
    options: [
      { label: '1 hour', description: '' },
      { label: '2 hours (Recommended)', description: '' },
      { label: '3 horas (Recomendado)', description: '' },
    ],
  };

  it('shows the tag instead of the suffix the agent wrote', () => {
    renderQuestions([recommended]);
    expect(screen.getByRole('radio', { name: '2 hours Recomendada' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '3 horas Recomendada' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '1 hour' })).toBeInTheDocument();
    expect(screen.queryByText(/\(Recommended\)|\(Recomendado\)/)).toBeNull();
  });

  it('the answer sent is the label exactly as the agent wrote it', async () => {
    const { resolveAttention, user } = renderQuestions([recommended]);
    await user.click(screen.getByRole('radio', { name: /2 hours/ }));
    await user.click(screen.getByRole('button', { name: 'Responder' }));
    expect(resolveAttention).toHaveBeenCalledWith('q1', {
      decision: 'allow',
      answers: { 'How many hours?': '2 hours (Recommended)' },
    });
  });

  it('a recommended option of a question with several answers is sent untouched too', async () => {
    const { resolveAttention, user } = renderQuestions([
      {
        question: 'Which cards?',
        header: '',
        multiSelect: true,
        options: [
          { label: 'Story (Recommended)', description: '' },
          { label: 'Subtask', description: '' },
        ],
      },
    ]);
    await user.click(screen.getByRole('checkbox', { name: 'Story Recomendada' }));
    await user.click(screen.getByRole('button', { name: 'Responder' }));
    expect(resolveAttention).toHaveBeenCalledWith('q1', {
      decision: 'allow',
      answers: { 'Which cards?': ['Story (Recommended)'] },
    });
  });
});

describe('attention card that gives its room to the flow', () => {
  function renderCollapsible(overrides: Parameters<typeof attentionItem>[0] = {}) {
    const { resolveAttention, client } = resolvingClient();
    const item = attentionItem({
      input: { command: 'gh pr ready 12' },
      reason: 'The review must leave the draft.',
      canRemember: true,
      ...overrides,
    });
    renderWithPanel(<AttentionCard item={item} pinned collapsible />, { client });
    return { resolveAttention, user: userEvent.setup() };
  }

  it('starts as one row with the title, who asks, the exact command and the two answers', () => {
    renderCollapsible();
    const card = screen.getByRole('article', { name: 'Leave draft' });
    expect(card).toHaveTextContent('Leave draft');
    expect(card).toHaveTextContent('Agente do projeto');
    expect(card).toHaveTextContent('gh pr ready 12');
    expect(within(card).getByRole('button', { name: 'Permitir' })).toBeEnabled();
    expect(within(card).getByRole('button', { name: 'Negar' })).toBeEnabled();
    expect(within(card).getByRole('button', { name: 'Ver o pedido' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('leaves the reason and the approval for the whole session to the open request', () => {
    renderCollapsible();
    const card = screen.getByRole('article', { name: 'Leave draft' });
    expect(card).not.toHaveTextContent('Motivo do pedido');
    expect(within(card).queryByRole('button', { name: 'Permitir sempre nesta sessão' })).toBeNull();
  });

  it('allowing from the row sends the approval', async () => {
    const { resolveAttention, user } = renderCollapsible();
    await user.click(screen.getByRole('button', { name: 'Permitir' }));
    expect(resolveAttention).toHaveBeenCalledWith('a1', { decision: 'allow' });
  });

  it('denying from the row opens the request to ask for the reason', async () => {
    const { resolveAttention, user } = renderCollapsible();
    await user.click(screen.getByRole('button', { name: 'Negar' }));
    expect(screen.getByRole('textbox', { name: 'Motivo (opcional)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Recolher o pedido' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(resolveAttention).not.toHaveBeenCalled();
  });

  it('the request opens and closes on the same button, which keeps the focus', async () => {
    const { user } = renderCollapsible();
    const toggle = screen.getByRole('button', { name: 'Ver o pedido' });
    await user.click(toggle);
    const card = screen.getByRole('article', { name: 'Leave draft' });
    expect(card).toHaveTextContent('Motivo do pedido: The review must leave the draft.');
    expect(
      within(card).getByRole('button', { name: 'Permitir sempre nesta sessão' }),
    ).toBeVisible();
    expect(toggle).toHaveAccessibleName('Recolher o pedido');
    expect(toggle).toHaveFocus();
    await user.click(toggle);
    expect(card).not.toHaveTextContent('Motivo do pedido');
    expect(toggle).toHaveAccessibleName('Ver o pedido');
    expect(toggle).toHaveFocus();
  });

  it('a question keeps what was chosen while it is closed', async () => {
    const { resolveAttention, client } = resolvingClient();
    const item = attentionItem({
      id: 'q1',
      kind: 'question',
      toolName: 'AskUserQuestion',
      title: 'Missing data',
      input: {},
      questions: [hours],
      canRemember: false,
    });
    renderWithPanel(<AttentionCard item={item} pinned collapsible />, { client });
    const user = userEvent.setup();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getByRole('button', { name: 'Responder' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Ver o pedido' }));
    await user.click(screen.getByRole('radio', { name: '2 hours' }));
    await user.click(screen.getByRole('button', { name: 'Recolher o pedido' }));
    expect(screen.queryByRole('radio')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Responder' }));
    expect(resolveAttention).toHaveBeenCalledWith('q1', {
      decision: 'allow',
      answers: { 'How many hours?': '2 hours' },
    });
  });

  it('a card that was asked for by name opens whole', () => {
    const { client } = resolvingClient();
    renderWithPanel(
      <AttentionCard
        item={attentionItem({ reason: 'The review must leave the draft.' })}
        pinned
        collapsible
        focusRequest="asked"
      />,
      { client },
    );
    expect(screen.getByRole('article', { name: 'Leave draft' })).toHaveTextContent(
      'Motivo do pedido',
    );
  });

  it('a card that keeps its room has no such button', () => {
    renderPermission();
    expect(screen.queryByRole('button', { name: 'Ver o pedido' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Recolher o pedido' })).toBeNull();
  });
});
