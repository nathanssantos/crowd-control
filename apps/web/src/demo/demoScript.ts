import { DEFAULT_ACCOUNT, DEFAULT_ACCOUNT_ID, HAND_OVER_TOOL } from '@crowd-control/protocol';
import type {
  AgentIdentity,
  AttentionItem,
  AttentionResolution,
  DomainEvent,
  EngineActivity,
  LiveFrame,
  LoadedInstruction,
  ModelOption,
  Project,
  Question,
} from '@crowd-control/protocol';

export interface DemoContext {
  resolutionOf: (attentionId: string) => AttentionResolution | null;
}

export type DemoStep =
  | { kind: 'emit'; events: (context: DemoContext) => DomainEvent[] }
  | { kind: 'live'; frames: LiveFrame[] }
  | { kind: 'wait'; attentionIds: string[] };

export const DEMO_MODEL = 'claude-opus-5-5';
const SMALL_MODEL = 'claude-haiku-5-5';
const MIDDLE_MODEL = 'claude-sonnet-5-5';
const MAIN_EFFORT = 'xhigh';
export const DEMO_CLAUDE_CODE_VERSION = '3.4.0';
export const LOJA_SESSION_ID = 'session-loja-main';
export const SCREENSHOT_ATTACHMENT_ID = 'attachment-print-revisao';

export const LOJA_PROJECT_ID = 'project-loja';
export const ESTOQUE_PROJECT_ID = 'project-estoque';
const ESTOQUE_SESSION_ID = 'session-estoque-main';
const VITRINE_SESSION_ID = 'session-loja-vitrine';
const LOJA_REQUEST_ID = 'request-loja-revisao';
const READY_ATTENTION_ID = 'attention-pr-ready';
const HOURS_ATTENTION_ID = 'attention-horas';
const BLOCKED_ATTENTION_ID = 'attention-push-barrado';
const BLOCKED_TOOL_ID = 'tool-push-forcado';
const REVIEWERS_FILE = '/home/dev/projetos/loja/relatorios/revisores.md';
const LOOP_LASTED_MS = 1000 * 60 * 60 * 10; // 10 h
const READY_TOOL_ID = 'tool-pr-ready';
const HOURS_TOOL_ID = 'tool-perguntar-horas';
const REVIEWS_AGENT_TOOL_ID = 'tool-agente-relatorios';
const GATE_AGENT_TOOL_ID = 'tool-agente-portao';
const DEBT_AGENT_TOOL_ID = 'tool-agente-dividas';
const DESCRIPTORS_AGENT_TOOL_ID = 'tool-agente-descritores';
const DESCRIPTOR_FIX_AGENT_TOOL_ID = 'tool-agente-descritor-pagamento';

const REVIEWERS_REPORT = [
  '## Veredito: Aprovado com ressalvas',
  '',
  'Li os dois relatórios da revisão 12. Os dois revisores fecharam, e nenhum bloqueia a mescla.',
  '',
  '| Revisor | Veredito | Achados |',
  '|---|---|---|',
  '| code-review | Aprovado com ressalvas | 2 |',
  '| lessons-reviewer | Aprovado | 0 |',
  '',
  '### Ressalvas',
  '',
  '1. **Texto do botão de pagamento.** O rótulo junta um texto nosso com o nome que vem do servidor. Virou a dívida TD-014.',
  '2. **Foco no modal de confirmação.** Ao fechar, o foco não volta para o botão que abriu. Virou a dívida TD-015.',
  '',
  '### O que conferi',
  '',
  '- Os dois relatórios são do commit `9f8e7d6`, o último de código.',
  '- As duas dívidas estão em `docs/dividas.md`, com a revisão 12 como origem.',
  '- Nenhum achado ficou sem resposta na revisão.',
  '',
  'Nada impede tirar a revisão do rascunho.',
].join('\n');

const DESCRIPTORS_REPORT = [
  '## Veredito: Reprovado',
  '',
  'O print diz que os descritores do teste de ponta a ponta estão atualizados. Um deles não está.',
  '',
  '### O que falhou',
  '',
  '- `e2e/pagamento.descritor.ts` ainda descreve o botão **Pagar agora**. A revisão 12 trocou o rótulo para **Concluir pagamento**.',
  '- O passo "confirma o pedido" procura o modal pelo título antigo.',
  '',
  '### O que está certo',
  '',
  '- `e2e/carrinho.descritor.ts` e `e2e/vitrine.descritor.ts` acompanham as telas alteradas.',
  '- O teste de ponta a ponta só roda na release, como o print afirma.',
  '',
  '### Como resolver',
  '',
  '1. Trocar o rótulo e o título no descritor de pagamento.',
  '2. Rodar só esse descritor, para ver os dois passos passarem.',
  '',
  'Sem isso, a release quebra no primeiro passo de pagamento.',
].join('\n');
const REVIEW_URL = 'https://example.test/loja/loja-web/pull/12';
const RELEASE_URL = 'https://example.test/loja/loja-web/pull/13';
const REPORT_URL = 'https://example.test/artifact/relatorio-de-entrega';
const MS_PER_MINUTE = 1000 * 60; // 1 min
const RATE_LIMIT_RESET_MS = MS_PER_MINUTE * 90;

const MAIN_AGENT: AgentIdentity = {
  agentId: null,
  name: null,
  agentType: null,
  model: DEMO_MODEL,
  effort: MAIN_EFFORT,
};

const HOURS_QUESTIONS: Question[] = [
  {
    question: 'Quantas horas lançar nesta entrega?',
    header: 'Horas',
    multiSelect: false,
    options: [
      { label: '1 hora', description: 'Só o fechamento da revisão.' },
      {
        label: '2 horas (Recomendado)',
        description: 'O fechamento e a conferência dos relatórios.',
      },
      { label: '4 horas', description: 'Inclui a rodada de ajustes.' },
    ],
  },
  {
    question: 'Em quais cartões lançar?',
    header: 'Cartões',
    multiSelect: true,
    options: [
      { label: 'História', description: 'O cartão da história no board.' },
      { label: 'Subtarefa de front', description: '' },
      { label: 'Subtarefa de back', description: '' },
    ],
  },
];

function project(id: string, name: string, folder: string, createdAt: string): Project {
  return { id, name, path: `/home/dev/projetos/${folder}`, createdAt };
}

function initialized(sessionId: string, folder: string, effort: string): DomainEvent {
  return {
    type: 'session.initialized',
    payload: {
      sessionId,
      claudeSessionId: `claude-${sessionId}`,
      claudeCodeVersion: DEMO_CLAUDE_CODE_VERSION,
      model: DEMO_MODEL,
      effort,
      permissionMode: 'default',
      cwd: `/home/dev/projetos/${folder}`,
      authentication: 'none',
      skills: ['implement', 'review', 'deliver', 'log-time'],
      slashCommands: ['/compact', '/review', '/deliver'],
      agents: ['code-review', 'general-purpose'],
      mcpServers: [
        { name: 'board', status: 'connected' },
        { name: 'chat', status: 'needs-auth' },
      ],
    },
  };
}

function said(
  sessionId: string,
  messageId: string,
  text: string,
  tool: string | null,
): DomainEvent {
  return {
    type: 'message.assistant',
    payload: { sessionId, messageId, agentToolUseId: tool, kind: 'text', text },
  };
}

function toolStarted(
  toolUseId: string,
  name: string,
  input: Record<string, unknown>,
  agentToolUseId: string | null = null,
): DomainEvent {
  return {
    type: 'tool.started',
    payload: { sessionId: LOJA_SESSION_ID, toolUseId, agentToolUseId, name, input },
  };
}

function toolFinished(
  toolUseId: string,
  output: string,
  structured: Record<string, unknown> | null = null,
  isError = false,
): DomainEvent {
  return {
    type: 'tool.finished',
    payload: {
      sessionId: LOJA_SESSION_ID,
      toolUseId,
      isError,
      output,
      truncated: false,
      structured,
    },
  };
}

function taskCreated(taskId: string, subject: string, activeForm: string): DomainEvent[] {
  const toolUseId = `tool-passo-${taskId}`;
  return [
    toolStarted(toolUseId, 'TaskCreate', { subject, description: '', activeForm }),
    toolFinished(toolUseId, `Task #${taskId} created`, { task: { id: taskId, subject } }),
  ];
}

function taskUpdated(toolUseId: string, input: Record<string, unknown>): DomainEvent[] {
  return [toolStarted(toolUseId, 'TaskUpdate', input), toolFinished(toolUseId, 'Task updated')];
}

function finishedSession(options: {
  projectId: string;
  sessionId: string;
  requestId: string;
  folder: string;
  title: string;
  main: boolean;
  startedAt: string;
  request: string;
  answer: string;
  costUsd: number;
  profile: 'complex' | 'simple';
  effort: 'xhigh' | 'medium';
}): DomainEvent[] {
  const { projectId, sessionId, requestId, startedAt } = options;
  return [
    {
      type: 'request.created',
      payload: {
        request: {
          id: requestId,
          projectId,
          sessionId,
          text: options.request,
          attachments: [],
          createdAt: startedAt,
        },
      },
    },
    {
      type: 'session.started',
      payload: { sessionId, projectId, title: options.title, main: options.main, startedAt },
    },
    initialized(sessionId, options.folder, options.effort),
    {
      type: 'message.user',
      payload: {
        sessionId,
        messageId: `${sessionId}-pedido`,
        requestId,
        text: options.request,
        attachments: [],
      },
    },
    said(sessionId, `${sessionId}-resposta`, options.answer, null),
    {
      type: 'turn.finished',
      payload: {
        sessionId,
        outcome: 'success',
        isError: false,
        result: options.answer,
        costUsd: options.costUsd,
        durationMs: 95000,
        turns: 4,
        inputTokens: 18200,
        outputTokens: 940,
      },
    },
    { type: 'session.state_changed', payload: { sessionId, state: 'idle' } },
    { type: 'request.state_changed', payload: { requestId, state: 'done' } },
    {
      type: 'session.engine_chosen',
      payload: { sessionId, profile: options.profile, model: 'opus', effort: options.effort },
    },
  ];
}

function earlier(time: string, minutes: number): string {
  return new Date(Date.parse(time) - minutes * MS_PER_MINUTE).toISOString();
}

export function demoPrelude(startedAt: string): DomainEvent[] {
  return [
    {
      type: 'project.registered',
      payload: { project: project(LOJA_PROJECT_ID, 'Loja', 'loja', startedAt) },
    },
    {
      type: 'project.registered',
      payload: { project: project(ESTOQUE_PROJECT_ID, 'Estoque', 'estoque', startedAt) },
    },
    ...finishedSession({
      projectId: ESTOQUE_PROJECT_ID,
      sessionId: ESTOQUE_SESSION_ID,
      requestId: 'request-estoque-relatorio',
      folder: 'estoque',
      title: 'Estoque',
      main: true,
      startedAt: earlier(startedAt, 190),
      request: 'Atualiza o relatório semanal de estoque',
      answer: 'Relatório atualizado. Os três itens abaixo do mínimo estão na primeira tabela.',
      costUsd: 0.18,
      profile: 'complex',
      effort: 'xhigh',
    }),
    ...finishedSession({
      projectId: LOJA_PROJECT_ID,
      sessionId: VITRINE_SESSION_ID,
      requestId: 'request-loja-vitrine',
      folder: 'loja',
      title: 'Revisar o texto da vitrine',
      main: false,
      startedAt: earlier(startedAt, 75),
      request: 'Revisa o texto da vitrine nova',
      answer: 'Revisei os seis blocos. Troquei duas frases longas por frases curtas.',
      costUsd: 0.07,
      profile: 'simple',
      effort: 'medium',
    }),
    ...demoAccounts(startedAt),
  ];
}

const DEMO_PERSONAL_ACCOUNT_ID = 'account-pessoal';
const MINUTES_TO_SESSION_RESET = -70;
const MINUTES_SINCE_THE_LAST_SESSION_RESET = 40;
const MINUTES_TO_WEEK_RESET = -60 * 50;

function demoAccounts(startedAt: string): DomainEvent[] {
  const sessionResetsAt = earlier(startedAt, MINUTES_TO_SESSION_RESET);
  return [
    {
      type: 'account.saved',
      payload: {
        account: {
          ...DEFAULT_ACCOUNT,
          identity: {
            organization: 'Loja Exemplo',
            plan: 'team',
            email: 'd•••@loja.example',
            authentication: 'claude.ai',
            checkedAt: startedAt,
          },
        },
      },
    },
    {
      type: 'account.saved',
      payload: {
        account: {
          id: DEMO_PERSONAL_ACCOUNT_ID,
          label: 'Pessoal',
          configDirectory: '/home/dev/.crowd-control/contas/pessoal',
          enabled: true,
          allowedProjectIds: null,
          identity: {
            organization: null,
            plan: 'max',
            email: 'p•••@casa.example',
            authentication: 'claude.ai',
            checkedAt: startedAt,
          },
        },
      },
    },
    {
      type: 'account.usage_read',
      payload: {
        accountId: DEFAULT_ACCOUNT_ID,
        windows: [
          { limitType: 'five_hour', label: null, utilization: 0.42, resetsAt: sessionResetsAt },
          {
            limitType: 'seven_day',
            label: null,
            utilization: 0.18,
            resetsAt: earlier(startedAt, MINUTES_TO_WEEK_RESET),
          },
        ],
      },
    },
    {
      type: 'session.account_changed',
      payload: {
        sessionId: ESTOQUE_SESSION_ID,
        accountId: DEFAULT_ACCOUNT_ID,
        previousAccountId: null,
        reason: 'started',
        limitType: null,
        resetsAt: null,
      },
    },
    {
      type: 'session.account_changed',
      payload: {
        sessionId: ESTOQUE_SESSION_ID,
        accountId: DEMO_PERSONAL_ACCOUNT_ID,
        previousAccountId: DEFAULT_ACCOUNT_ID,
        reason: 'near_limit',
        limitType: 'five_hour',
        resetsAt: earlier(startedAt, MINUTES_SINCE_THE_LAST_SESSION_RESET),
      },
    },
    {
      type: 'session.account_changed',
      payload: {
        sessionId: ESTOQUE_SESSION_ID,
        accountId: DEFAULT_ACCOUNT_ID,
        previousAccountId: DEMO_PERSONAL_ACCOUNT_ID,
        reason: 'preferred_back',
        limitType: null,
        resetsAt: null,
      },
    },
  ];
}

const DEMO_MODELS: ModelOption[] = [
  {
    value: 'opus',
    displayName: 'Opus',
    description: 'O mais capaz, para trabalho que pede julgamento.',
    effortLevels: ['low', 'medium', 'high', 'xhigh', 'max'],
  },
  {
    value: 'sonnet',
    displayName: 'Sonnet',
    description: 'Equilíbrio entre rapidez e capacidade.',
    effortLevels: ['low', 'medium', 'high'],
  },
  { value: 'haiku', displayName: 'Haiku', description: 'O mais rápido.', effortLevels: [] },
];

function activity(current: EngineActivity): DemoStep {
  return {
    kind: 'live',
    frames: [
      { live: 'activity', sessionId: LOJA_SESSION_ID, agentToolUseId: null, activity: current },
    ],
  };
}

function writing(text: string): DemoStep {
  return {
    kind: 'live',
    frames: [
      { live: 'text', sessionId: LOJA_SESSION_ID, agentToolUseId: null, kind: 'text', text },
    ],
  };
}

function blockedOutcome(context: DemoContext): DomainEvent[] {
  const allowed = context.resolutionOf(BLOCKED_ATTENTION_ID)?.decision === 'allow';
  return [
    toolFinished(
      BLOCKED_TOOL_ID,
      allowed ? 'Everything up-to-date' : 'O modo automático barrou esta ação.',
      null,
      !allowed,
    ),
    { type: 'session.state_changed', payload: { sessionId: LOJA_SESSION_ID, state: 'working' } },
    { type: 'request.state_changed', payload: { requestId: LOJA_REQUEST_ID, state: 'running' } },
  ];
}

function instructionsLoaded(path: string, scope: LoadedInstruction['scope']): DomainEvent {
  return {
    type: 'session.instructions_loaded',
    payload: { sessionId: LOJA_SESSION_ID, instruction: { path, scope, reason: 'session_start' } },
  };
}

function emit(...events: DomainEvent[]): DemoStep {
  return { kind: 'emit', events: () => events };
}

function attention(
  item: Pick<AttentionItem, 'id' | 'kind' | 'toolName' | 'toolUseId' | 'title' | 'description'> &
    Partial<Pick<AttentionItem, 'input' | 'questions' | 'canRemember' | 'reason'>>,
  createdAt: string,
): DomainEvent {
  return {
    type: 'attention.raised',
    payload: {
      item: {
        sessionId: LOJA_SESSION_ID,
        projectId: LOJA_PROJECT_ID,
        agentId: null,
        asker: MAIN_AGENT,
        input: {},
        questions: [],
        canRemember: false,
        startsOnDecline: false,
        createdAt,
        ...item,
      },
    },
  };
}

interface SpawnRequest {
  agentId: string;
  toolUseId: string;
  parentAgentId: string | null;
  description: string;
  name: string | null;
  agentType: string | null;
  requestedModel: string | null;
  requestedEffort: string | null;
}

function spawned(request: SpawnRequest): DomainEvent {
  return {
    type: 'agent.spawned',
    payload: { sessionId: LOJA_SESSION_ID, taskType: 'local_agent', background: false, ...request },
  };
}

function observed(
  agentId: string | null,
  seen: { model: string | null; effort: string | null },
): DomainEvent {
  return {
    type: 'agent.observed',
    payload: { sessionId: LOJA_SESSION_ID, agentId, agentToolUseId: null, ...seen },
  };
}

function progressed(
  agentId: string,
  totalTokens: number,
  toolUses: number,
  durationMs: number,
  lastToolName: string,
): DomainEvent {
  return {
    type: 'agent.progress',
    payload: {
      sessionId: LOJA_SESSION_ID,
      agentId,
      totalTokens,
      toolUses,
      durationMs,
      lastToolName,
      summary: null,
    },
  };
}

function agentFinished(agentId: string, summary: string): DomainEvent[] {
  return ['', summary].map((reported) => ({
    type: 'agent.finished',
    payload: { sessionId: LOJA_SESSION_ID, agentId, status: 'completed', summary: reported },
  }));
}

function readyOutcome(context: DemoContext): DomainEvent[] {
  const resolution = context.resolutionOf(READY_ATTENTION_ID);
  if (resolution?.decision !== 'allow') {
    return [toolFinished(READY_TOOL_ID, 'A pessoa negou esta ação.', null, true)];
  }
  return [
    toolFinished(READY_TOOL_ID, `✓ A revisão 12 saiu do rascunho\n${REVIEW_URL}`),
    ...taskUpdated('tool-passo-1-feito', { taskId: '1', status: 'completed' }),
    ...taskUpdated('tool-passo-2-andando', { taskId: '2', status: 'in_progress' }),
  ];
}

function hoursOutcome(context: DemoContext): DomainEvent[] {
  const resolution = context.resolutionOf(HOURS_ATTENTION_ID);
  if (resolution?.decision !== 'allow') {
    return [toolFinished(HOURS_TOOL_ID, 'A pessoa preferiu não responder.', null, true)];
  }
  return [toolFinished(HOURS_TOOL_ID, JSON.stringify(resolution.answers, null, 2))];
}

const CLOSING_SUMMARY = [
  '### Resumo',
  '',
  '| Passo | Situação |',
  '|---|---|',
  '| Tirar a revisão 12 do rascunho | conferido acima |',
  '| Pedir a aprovação | em andamento |',
  '| Mesclar, mover o cartão e lançar as horas | esperam a aprovação |',
  '',
  'O que ficou de fora:',
  '',
  '- a mescla, que só entra depois da aprovação;',
  '- o cartão, que muda de coluna depois da mescla.',
  '',
  `A revisão de release está em [pull/13](${RELEASE_URL}).`,
].join('\n');

export function demoScript(startedAt: string, screenshotBytes: number): DemoStep[] {
  const screenshot = {
    id: SCREENSHOT_ATTACHMENT_ID,
    name: 'print-da-revisao.png',
    mediaType: 'image/png',
    size: screenshotBytes,
  };
  return [
    emit(
      {
        type: 'request.created',
        payload: {
          request: {
            id: LOJA_REQUEST_ID,
            projectId: LOJA_PROJECT_ID,
            sessionId: LOJA_SESSION_ID,
            text: 'Termina isso aqui',
            attachments: [screenshot],
            createdAt: startedAt,
          },
        },
      },
      {
        type: 'session.started',
        payload: {
          sessionId: LOJA_SESSION_ID,
          projectId: LOJA_PROJECT_ID,
          title: 'Loja',
          main: true,
          startedAt,
        },
      },
      initialized(LOJA_SESSION_ID, 'loja', MAIN_EFFORT),
      instructionsLoaded('/home/dev/.claude/CLAUDE.md', 'user'),
      instructionsLoaded('/home/dev/projetos/loja/CLAUDE.md', 'project'),
      instructionsLoaded('/home/dev/projetos/loja/CLAUDE.local.md', 'local'),
      {
        type: 'session.engine_chosen',
        payload: { sessionId: LOJA_SESSION_ID, profile: 'complex', model: 'opus', effort: 'xhigh' },
      },
      {
        type: 'session.capabilities',
        payload: {
          sessionId: LOJA_SESSION_ID,
          models: DEMO_MODELS,
          agentTypes: [
            {
              name: 'code-review',
              description: 'Revisa um diff atrás de defeitos.',
              model: 'haiku',
            },
            {
              name: 'general-purpose',
              description: 'Pesquisa e tarefas de vários passos.',
              model: null,
            },
          ],
        },
      },
      {
        type: 'message.user',
        payload: {
          sessionId: LOJA_SESSION_ID,
          messageId: 'mensagem-pedido',
          requestId: LOJA_REQUEST_ID,
          text: 'Termina isso aqui',
          attachments: [screenshot],
        },
      },
      { type: 'request.state_changed', payload: { requestId: LOJA_REQUEST_ID, state: 'running' } },
      { type: 'session.state_changed', payload: { sessionId: LOJA_SESSION_ID, state: 'working' } },
    ),
    activity({ kind: 'requesting' }),
    activity({ kind: 'thinking', tokens: 1240 }),
    emit({
      type: 'message.assistant',
      payload: {
        sessionId: LOJA_SESSION_ID,
        messageId: 'mensagem-raciocinio',
        agentToolUseId: null,
        kind: 'thinking',
        text: 'O print passa adiante a revisão 12. Ele afirma que ela está em rascunho, que os revisores fecharam e que o portão passou. Antes de agir, confiro cada afirmação.',
      },
    }),
    emit(
      said(
        LOJA_SESSION_ID,
        'mensagem-plano',
        'O print fala da **revisão 12**. Vou conferir o que ele afirma antes de mexer em qualquer coisa.',
        null,
      ),
    ),
    emit(
      toolStarted('tool-ver-revisao', 'Bash', {
        command: 'gh pr view 12 --json isDraft,reviewDecision,statusCheckRollup',
        description: 'Lê o estado da revisão 12',
      }),
      observed(null, { model: null, effort: MAIN_EFFORT }),
      {
        type: 'usage.rate_limited',
        payload: { sessionId: LOJA_SESSION_ID, status: 'allowed', resetsAt: null },
      },
    ),
    activity({
      kind: 'tool_progress',
      toolUseId: 'tool-ver-revisao',
      toolName: 'Bash',
      elapsedSeconds: 3,
    }),
    emit(
      toolFinished(
        'tool-ver-revisao',
        '{\n  "isDraft": true,\n  "reviewDecision": "REVIEW_REQUIRED",\n  "statusCheckRollup": []\n}',
      ),
    ),
    emit(toolStarted('tool-ler-relatorio', 'Read', { file_path: 'docs/revisoes/revisao-12.md' })),
    emit(
      toolFinished(
        'tool-ler-relatorio',
        '# Revisão 12\n\nRevisores: aprovado com ressalvas.\nRessalvas registradas como dívida.',
      ),
    ),
    emit(...taskCreated('1', 'Tirar a revisão 12 do rascunho', 'Tirando a revisão do rascunho')),
    emit(...taskCreated('2', 'Pedir a aprovação', 'Pedindo a aprovação')),
    emit(
      ...taskCreated('3', 'Mesclar na branch de integração', 'Mesclando na branch de integração'),
    ),
    emit(...taskCreated('4', 'Mover o cartão no board', 'Movendo o cartão')),
    emit(...taskCreated('5', 'Lançar as horas', 'Lançando as horas')),
    emit(
      ...taskUpdated('tool-passo-2-espera', { taskId: '2', addBlockedBy: ['1'] }),
      ...taskUpdated('tool-passo-3-espera', { taskId: '3', addBlockedBy: ['2'] }),
      ...taskUpdated('tool-passo-4-espera', { taskId: '4', addBlockedBy: ['3'] }),
      ...taskUpdated('tool-passo-1-andando', { taskId: '1', status: 'in_progress' }),
    ),
    emit(
      said(
        LOJA_SESSION_ID,
        'mensagem-agentes',
        'Montei os cinco passos. Três agentes conferem em paralelo os relatórios dos revisores, o portão e os descritores do teste de ponta a ponta.',
        null,
      ),
    ),
    emit(
      toolStarted(REVIEWS_AGENT_TOOL_ID, 'Agent', {
        description: 'Conferir os relatórios dos revisores',
        subagent_type: 'code-review',
        name: 'conferente',
        model: 'haiku',
        prompt: 'Leia os relatórios da revisão 12 e diga se todos fecharam.',
      }),
      spawned({
        agentId: 'agent-relatorios',
        toolUseId: REVIEWS_AGENT_TOOL_ID,
        parentAgentId: null,
        description: 'Conferir os relatórios dos revisores',
        name: 'conferente',
        agentType: 'code-review',
        requestedModel: 'haiku',
        requestedEffort: null,
      }),
      toolStarted(GATE_AGENT_TOOL_ID, 'Agent', {
        description: 'Conferir o portão no commit final',
        subagent_type: 'general-purpose',
        prompt: 'Confira em que commit o portão rodou e o que entrou depois dele.',
      }),
      spawned({
        agentId: 'agent-portao',
        toolUseId: GATE_AGENT_TOOL_ID,
        parentAgentId: null,
        description: 'Conferir o portão no commit final',
        name: null,
        agentType: 'general-purpose',
        requestedModel: 'opus',
        requestedEffort: 'medium',
      }),
      toolStarted(DESCRIPTORS_AGENT_TOOL_ID, 'Agent', {
        description: 'Conferir os descritores do teste de ponta a ponta',
        subagent_type: 'general-purpose',
        name: 'descritores',
        model: 'sonnet',
        effort: 'medium',
        prompt: 'Confira se cada tela alterada na revisão 12 tem o descritor atualizado.',
      }),
      spawned({
        agentId: 'agent-descritores',
        toolUseId: DESCRIPTORS_AGENT_TOOL_ID,
        parentAgentId: null,
        description: 'Conferir os descritores do teste de ponta a ponta',
        name: 'descritores',
        agentType: 'general-purpose',
        requestedModel: 'sonnet',
        requestedEffort: 'medium',
      }),
    ),
    emit(
      toolStarted(
        'tool-relatorios-comentarios',
        'Bash',
        { command: 'gh pr view 12 --comments' },
        REVIEWS_AGENT_TOOL_ID,
      ),
      toolStarted(
        'tool-portao-log',
        'Bash',
        { command: 'git log --oneline -5' },
        GATE_AGENT_TOOL_ID,
      ),
      toolStarted(
        'tool-descritores-diff',
        'Bash',
        { command: 'git diff --stat origin/develop...HEAD -- src/telas e2e' },
        DESCRIPTORS_AGENT_TOOL_ID,
      ),
      observed('agent-relatorios', { model: SMALL_MODEL, effort: null }),
      observed('agent-portao', { model: DEMO_MODEL, effort: 'medium' }),
      observed('agent-descritores', { model: MIDDLE_MODEL, effort: 'medium' }),
    ),
    emit(
      toolFinished(
        'tool-relatorios-comentarios',
        'code-review: aprovado com ressalvas\nlessons-reviewer: aprovado',
      ),
      progressed('agent-relatorios', 8400, 1, 9000, 'Bash'),
      toolFinished(
        'tool-portao-log',
        'a1b2c3d docs: describe the release steps\n9f8e7d6 feat(shop): finish the checkout review',
      ),
      progressed('agent-portao', 6100, 1, 8000, 'Bash'),
      toolFinished(
        'tool-descritores-diff',
        ' src/telas/pagamento.tsx | 14 +++---\n src/telas/carrinho.tsx  |  6 +-\n e2e/carrinho.descritor.ts |  4 +-',
      ),
      progressed('agent-descritores', 7300, 1, 9000, 'Bash'),
    ),
    emit(
      toolStarted(
        DEBT_AGENT_TOOL_ID,
        'Agent',
        {
          description: 'Listar as dívidas registradas',
          subagent_type: 'general-purpose',
          model: 'sonnet',
          effort: 'low',
        },
        REVIEWS_AGENT_TOOL_ID,
      ),
      spawned({
        agentId: 'agent-dividas',
        toolUseId: DEBT_AGENT_TOOL_ID,
        parentAgentId: 'agent-relatorios',
        description: 'Listar as dívidas registradas',
        name: null,
        agentType: 'general-purpose',
        requestedModel: 'sonnet',
        requestedEffort: 'low',
      }),
    ),
    emit(
      toolStarted('tool-dividas-ler', 'Read', { file_path: 'docs/dividas.md' }, DEBT_AGENT_TOOL_ID),
      observed('agent-dividas', { model: MIDDLE_MODEL, effort: 'low' }),
    ),
    emit(
      toolFinished(
        'tool-dividas-ler',
        'TD-014 — texto do botão de pagamento\nTD-015 — foco no modal',
      ),
      progressed('agent-dividas', 3900, 1, 6000, 'Read'),
      ...agentFinished('agent-dividas', 'Duas dívidas registradas: TD-014 e TD-015.'),
      toolFinished(DEBT_AGENT_TOOL_ID, 'Duas dívidas registradas: TD-014 e TD-015.'),
    ),
    emit(
      said(
        LOJA_SESSION_ID,
        'mensagem-relatorios',
        'Os dois revisores fecharam. As ressalvas viraram TD-014 e TD-015.',
        REVIEWS_AGENT_TOOL_ID,
      ),
      progressed('agent-relatorios', 15200, 3, 21000, 'Agent'),
      toolStarted(
        'tool-relatorio-revisores',
        'SubagentHandback',
        { message: REVIEWERS_REPORT },
        REVIEWS_AGENT_TOOL_ID,
      ),
      ...agentFinished(
        'agent-relatorios',
        'Revisores fecharam. Ressalvas registradas como dívida.',
      ),
      toolStarted(
        'tool-entrega-revisores',
        HAND_OVER_TOOL,
        {
          title: 'Relatório dos revisores',
          path: REVIEWERS_FILE,
          note: 'O que cada revisor achou, com o commit conferido.',
        },
        REVIEWS_AGENT_TOOL_ID,
      ),
      toolFinished('tool-entrega-revisores', 'Entregue.'),
      toolFinished(REVIEWS_AGENT_TOOL_ID, 'Revisores fecharam. Ressalvas registradas como dívida.'),
    ),
    emit(
      said(
        LOJA_SESSION_ID,
        'mensagem-portao',
        'O portão rodou no commit 9f8e7d6. Depois dele só entrou um commit de documentação.',
        GATE_AGENT_TOOL_ID,
      ),
      progressed('agent-portao', 11800, 2, 17000, 'Bash'),
      {
        type: 'background.started',
        payload: {
          sessionId: LOJA_SESSION_ID,
          taskId: 'vigia-pipeline',
          toolUseId: null,
          description: 'Vigiar a pipeline da revisão 12',
          taskType: 'local_bash',
        },
      },
      ...agentFinished('agent-portao', 'Portão verde no commit final de código.'),
      toolFinished(GATE_AGENT_TOOL_ID, 'Portão verde no commit final de código.'),
    ),
    emit(
      toolStarted(
        'tool-descritores-ler',
        'Read',
        { file_path: 'e2e/pagamento.descritor.ts' },
        DESCRIPTORS_AGENT_TOOL_ID,
      ),
    ),
    emit(
      toolFinished('tool-descritores-ler', "botao: 'Pagar agora'\ntitulo: 'Confirmar o pedido'"),
      progressed('agent-descritores', 13600, 2, 19000, 'Read'),
      toolStarted(
        'tool-relatorio-descritores',
        'SubagentHandback',
        { message: DESCRIPTORS_REPORT },
        DESCRIPTORS_AGENT_TOOL_ID,
      ),
      ...agentFinished(
        'agent-descritores',
        'Reprovado: o descritor da tela de pagamento ficou para trás.',
      ),
      toolFinished(
        DESCRIPTORS_AGENT_TOOL_ID,
        'Reprovado: o descritor da tela de pagamento ficou para trás.',
      ),
    ),
    emit(
      said(
        LOJA_SESSION_ID,
        'mensagem-conferido',
        'Quase tudo que o print afirma confere. O descritor da tela de pagamento ficou para trás, e um agente já atualiza. Faltam duas coisas que dependem de você: tirar a revisão do rascunho e saber as horas.',
        null,
      ),
      toolStarted(DESCRIPTOR_FIX_AGENT_TOOL_ID, 'Agent', {
        description: 'Atualizar o descritor da tela de pagamento',
        subagent_type: 'general-purpose',
        name: 'descritor',
        model: 'sonnet',
        effort: 'medium',
        prompt: 'Troque o rótulo e o título no descritor de pagamento e rode só esse descritor.',
      }),
      spawned({
        agentId: 'agent-descritor-pagamento',
        toolUseId: DESCRIPTOR_FIX_AGENT_TOOL_ID,
        parentAgentId: null,
        description: 'Atualizar o descritor da tela de pagamento',
        name: 'descritor',
        agentType: 'general-purpose',
        requestedModel: 'sonnet',
        requestedEffort: 'medium',
      }),
      observed('agent-descritor-pagamento', { model: MIDDLE_MODEL, effort: 'medium' }),
    ),
    emit(
      toolStarted(
        'tool-descritor-editar',
        'Edit',
        { file_path: 'e2e/pagamento.descritor.ts' },
        DESCRIPTOR_FIX_AGENT_TOOL_ID,
      ),
      progressed('agent-descritor-pagamento', 4200, 1, 5000, 'Edit'),
    ),
    emit(
      {
        type: 'session.estimated',
        payload: {
          sessionId: LOJA_SESSION_ID,
          minutes: 25,
          note: 'Faltam a aprovação, a mescla e o lançamento das horas.',
        },
      },
      toolStarted(READY_TOOL_ID, 'Bash', {
        command: 'gh pr ready 12',
        description: 'Tira a revisão 12 do rascunho',
      }),
      attention(
        {
          id: READY_ATTENTION_ID,
          kind: 'permission',
          toolName: 'Bash',
          toolUseId: READY_TOOL_ID,
          title: '',
          description: '',
          input: { command: 'gh pr ready 12', description: 'Tira a revisão 12 do rascunho' },
          reason: 'A revisão precisa sair do rascunho antes do pedido de aprovação.',
          canRemember: true,
        },
        startedAt,
      ),
      toolStarted(HOURS_TOOL_ID, 'AskUserQuestion', { questions: HOURS_QUESTIONS }),
      attention(
        {
          id: HOURS_ATTENTION_ID,
          kind: 'question',
          toolName: 'AskUserQuestion',
          toolUseId: HOURS_TOOL_ID,
          title: 'Faltam dados para lançar as horas',
          description: 'O print não diz quantas horas nem em qual cartão.',
          input: { questions: HOURS_QUESTIONS },
          questions: HOURS_QUESTIONS,
        },
        new Date(Date.parse(startedAt) + 1000).toISOString(),
      ),
      { type: 'session.state_changed', payload: { sessionId: LOJA_SESSION_ID, state: 'waiting' } },
      { type: 'request.state_changed', payload: { requestId: LOJA_REQUEST_ID, state: 'waiting' } },
    ),
    { kind: 'wait', attentionIds: [READY_ATTENTION_ID, HOURS_ATTENTION_ID] },
    emit(
      { type: 'session.state_changed', payload: { sessionId: LOJA_SESSION_ID, state: 'working' } },
      { type: 'request.state_changed', payload: { requestId: LOJA_REQUEST_ID, state: 'running' } },
      toolFinished('tool-descritor-editar', 'O arquivo foi atualizado.'),
      progressed('agent-descritor-pagamento', 9800, 2, 14000, 'Bash'),
      ...agentFinished(
        'agent-descritor-pagamento',
        'Descritor de pagamento atualizado. Os dois passos passam.',
      ),
      toolFinished(
        DESCRIPTOR_FIX_AGENT_TOOL_ID,
        'Descritor de pagamento atualizado. Os dois passos passam.',
      ),
    ),
    { kind: 'emit', events: readyOutcome },
    { kind: 'emit', events: hoursOutcome },
    emit(
      toolStarted(BLOCKED_TOOL_ID, 'Bash', {
        command: 'git push origin develop --force-with-lease',
        description: 'Atualiza a branch de integração',
      }),
      {
        type: 'attention.raised',
        payload: {
          item: {
            id: BLOCKED_ATTENTION_ID,
            kind: 'permission',
            origin: 'auto_denied',
            sessionId: LOJA_SESSION_ID,
            projectId: LOJA_PROJECT_ID,
            toolName: 'Bash',
            toolUseId: BLOCKED_TOOL_ID,
            agentId: null,
            asker: MAIN_AGENT,
            title: '',
            description: '[Git Destructive] Reescreve o histórico de uma branch remota.',
            input: { command: 'git push origin develop --force-with-lease' },
            questions: [],
            canRemember: false,
            startsOnDecline: true,
            createdAt: new Date(Date.parse(startedAt) + 2000).toISOString(),
          },
        },
      },
      { type: 'session.state_changed', payload: { sessionId: LOJA_SESSION_ID, state: 'waiting' } },
      { type: 'request.state_changed', payload: { requestId: LOJA_REQUEST_ID, state: 'waiting' } },
    ),
    { kind: 'wait', attentionIds: [BLOCKED_ATTENTION_ID] },
    { kind: 'emit', events: blockedOutcome },
    emit(
      toolStarted('tool-abrir-release', 'Bash', {
        command: 'gh pr create --base main --head develop --title "Release 1.4"',
        description: 'Abre a revisão de release',
      }),
    ),
    emit(toolFinished('tool-abrir-release', `Creating pull request\n${RELEASE_URL}\n`)),
    emit(toolStarted('tool-relatorio', 'Artifact', { file_path: 'relatorio-de-entrega.html' })),
    emit(
      toolFinished('tool-relatorio', 'published', {
        url: REPORT_URL,
        title: 'Relatório de entrega',
      }),
    ),
    emit(
      toolStarted('tool-entrega-revisores-2', HAND_OVER_TOOL, {
        title: 'Relatório dos revisores',
        path: REVIEWERS_FILE,
        note: 'Agora com o descritor de pagamento corrigido.',
      }),
      toolFinished('tool-entrega-revisores-2', 'Entregue.'),
      {
        type: 'loop.finished',
        payload: {
          sessionId: LOJA_SESSION_ID,
          loop: {
            projectId: LOJA_PROJECT_ID,
            scope: 'epic-9',
            title: 'epic-9 — Centros de responsabilidade',
            reportUrl: 'https://example.test/relatorios/epic-9',
            counts: { done: 12, open: 1, inProgress: 0, blocked: 0, dropped: 2 },
            startedAt: new Date(Date.parse(startedAt) - LOOP_LASTED_MS).toISOString(),
            endedAt: startedAt,
          },
        },
      },
    ),
    writing('### Resumo\n\n'),
    writing('Escrevendo o resumo do que foi feito…'),
    emit(said(LOJA_SESSION_ID, 'mensagem-resumo', CLOSING_SUMMARY, null)),
    emit(
      {
        type: 'turn.finished',
        payload: {
          sessionId: LOJA_SESSION_ID,
          outcome: 'success',
          isError: false,
          result: 'Resumo entregue.',
          costUsd: 0.42,
          durationMs: 134000,
          turns: 18,
          inputTokens: 64300,
          outputTokens: 3120,
        },
      },
      { type: 'session.state_changed', payload: { sessionId: LOJA_SESSION_ID, state: 'idle' } },
      { type: 'request.state_changed', payload: { requestId: LOJA_REQUEST_ID, state: 'done' } },
    ),
    emit({
      type: 'usage.rate_limited',
      payload: {
        sessionId: LOJA_SESSION_ID,
        status: 'allowed_warning',
        resetsAt: new Date(Date.parse(startedAt) + RATE_LIMIT_RESET_MS).toISOString(),
        limitType: 'five_hour',
        utilization: 0.86,
      },
    }),
  ];
}
