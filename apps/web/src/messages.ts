import type {
  BoardBlock,
  ColumnClosedReason,
  EngineProfileName,
  FlowNodeState,
  LoadedInstruction,
  MoveRefusal,
  PermissionMode,
  RequestState,
  SessionState,
} from '@crowd-control/protocol';

const MINUTES_PER_HOUR = 60;

const SESSION_STATE_LABELS: Record<SessionState, string> = {
  working: 'Trabalhando',
  waiting: 'Espera você',
  idle: 'Pronta',
  failed: 'Falhou',
  stopped: 'Parada',
};

const REQUEST_STATE_LABELS: Record<RequestState, string> = {
  queued: 'Na fila',
  running: 'Em andamento',
  waiting: 'Espera você',
  done: 'Concluído',
  failed: 'Falhou',
  cancelled: 'Cancelado',
};

const PERMISSION_MODE_LABELS: Record<PermissionMode, string> = {
  default: 'Perguntar antes de agir',
  acceptEdits: 'Aceitar edições',
  plan: 'Só planejar',
  auto: 'Automático',
};

const PERMISSION_MODE_DESCRIPTIONS: Record<PermissionMode, string> = {
  default: 'O agente pede permissão antes de cada ação que muda algo.',
  acceptEdits: 'O agente edita arquivos sem perguntar. Comando ainda pede permissão.',
  plan: 'O agente só lê e planeja. Não muda nada.',
  auto: 'O agente segue sozinho. O que o classificador não aprovar chega aqui como pedido de autorização.',
};

const PROFILE_LABELS: Record<EngineProfileName, string> = {
  complex: 'Complexa',
  simple: 'Simples',
};

const PROFILE_TAGS: Record<EngineProfileName, string> = {
  complex: 'complexa',
  simple: 'simples',
};

const PROFILE_NAMES: Record<EngineProfileName, string> = {
  complex: 'Tarefa complexa',
  simple: 'Tarefa simples',
};

const INSTRUCTION_SCOPE_LABELS: Record<LoadedInstruction['scope'], string> = {
  user: 'do usuário',
  project: 'do projeto',
  local: 'local',
  managed: 'gerenciada',
};

const KNOWN_MODE_LABELS: Partial<Record<string, string>> = PERMISSION_MODE_LABELS;

const FLOW_STATE_WORDS: Record<FlowNodeState, string> = {
  pending: 'Pendente',
  ready: 'Pode começar',
  running: 'Rodando',
  waiting: 'Espera você',
  queued: 'Na fila',
  done: 'Concluído',
  failed: 'Falhou',
  blocked: 'Bloqueado',
  skipped: 'Pulado',
};

const PIPELINE_WORDS: Partial<Record<string, string>> = {
  success: 'pipeline verde',
  failed: 'pipeline falhou',
  failure: 'pipeline falhou',
  running: 'pipeline rodando',
  pending: 'pipeline na fila',
};

const COLUMN_CLOSED_WORDS: Record<ColumnClosedReason, string> = {
  final_status: 'Estado final: o painel não move para cá.',
  past_the_last_of_ours: 'Depois do último estado que é nosso.',
};

const BOARD_BLOCK_WORDS: Record<BoardBlock, string> = {
  provider_cannot_move: 'A skill deste projeto ainda não sabe mover card neste board.',
  no_write_secret: 'Falta, nesta máquina, a chave de escrita do board.',
  board_not_configured: 'O projeto não declara um board.',
};

const MOVE_REFUSAL_WORDS: Record<MoveRefusal, string> = {
  ...COLUMN_CLOSED_WORDS,
  ...BOARD_BLOCK_WORDS,
  outside_the_claim_path: 'Neste board a skill sabe só assumir um card, e este passo não é esse.',
  unknown_column: 'O board não tem essa coluna.',
  already_there: 'O card já está nessa coluna.',
  moved_meanwhile: 'O card mudou de coluna no board enquanto isso.',
  said_by_the_skill: 'A skill recusou.',
};

const DELIVERY_STAGE_WORDS: Partial<Record<string, string>> = {
  review_draft: 'Rascunho',
  awaiting_approval: 'Espera aprovação',
  approved: 'Aprovada',
  merged: 'Mesclada',
  in_staging: 'Em homologação',
  in_production: 'Em produção',
  closed: 'Fechada sem mesclar',
};

const DELIVERY_ACTION_WORDS: Partial<Record<string, string>> = {
  merge: 'mesclar',
  needs_reviewer: 'pedir revisor',
  nag: 'cobrar a revisão',
  pipeline_red: 'consertar o pipeline',
  validate_staging: 'validar em homologação',
  card_ahead_of_code: 'o card está à frente do código',
  log_hours: 'lançar horas',
};

const LOOP_MODE_WORDS: Partial<Record<string, string>> = {
  economic: 'econômico',
  balanced: 'equilibrado',
  performance: 'performance',
};

function plural(count: number, one: string, many: string): string {
  return count === 1 ? `1 ${one}` : `${count} ${many}`;
}

const RESOURCE_NAMES: Partial<Record<string, string>> = { machine: 'a máquina inteira' };

function resourceName(resource: string): string {
  return RESOURCE_NAMES[resource] ?? resource;
}

const PERMISSION_TITLES: Partial<Record<string, string>> = {
  Bash: 'Rodar comando',
  Write: 'Escrever arquivo',
  Edit: 'Editar arquivo',
  MultiEdit: 'Editar arquivo',
  NotebookEdit: 'Editar caderno',
  WebFetch: 'Abrir uma página',
  WebSearch: 'Buscar na web',
};

const AUTHENTICATION_LABELS: Partial<Record<string, string>> = {
  none: 'Login do Claude',
  oauth: 'Login do Claude',
  ANTHROPIC_API_KEY: 'Chave de API',
  apiKeyHelper: 'Chave de API',
};

function step(title: string, body: string) {
  return { title, body };
}

function summary(title: string, description: string) {
  return { title, description };
}

export const messages = {
  productName: 'Crowd Control',
  close: 'Fechar',
  retry: 'Tentar de novo',
  loading: 'Carregando…',
  skipToContent: 'Pular para o conteúdo',

  sessionStates: SESSION_STATE_LABELS,
  requestStates: REQUEST_STATE_LABELS,
  permissionModes: PERMISSION_MODE_LABELS,
  permissionModeLabel: (mode: string): string => KNOWN_MODE_LABELS[mode] ?? mode,

  agentStatuses: {
    running: 'Rodando',
    completed: 'Concluído',
    failed: 'Falhou',
    stopped: 'Interrompido',
  },

  agent: {
    projectAgent: 'Agente do projeto',
    sessionAgent: 'Agente da sessão',
    unnamedSubagent: 'Subagente',
    numbered: (ordinal: number) => `Agente ${ordinal}`,
    model: 'Modelo',
    effort: 'esforço',
    noEffortLevel: 'sem nível de esforço',
    assumed: 'previsto',
    assumedHint: 'Previsto. O Claude Code ainda não confirmou este valor.',
  },

  theme: {
    useLight: 'Usar o tema claro',
    useDark: 'Usar o tema escuro',
  },

  signIn: {
    title: 'Você ainda não entrou',
    description:
      'Abra o link que o serviço mostrou no terminal quando subiu. Ele grava o acesso neste navegador.',
    hint: 'Se o terminal já fechou, suba o serviço de novo e use o link novo.',
    reload: 'Já abri o link',
  },

  connection: {
    connecting: 'Conectando ao serviço…',
    reconnecting: 'Sem conexão com o serviço. Tentando de novo…',
    unreachableTitle: 'O serviço local não respondeu',
    unreachableDescription:
      'Confira se ele está rodando no terminal. O painel tenta de novo sozinho.',
  },

  shell: {
    stalePanel: 'O painel foi atualizado. Recarregue para ver a versão nova.',
    reload: 'Recarregar',
    navigation: 'Navegação',
    home: 'Início',
    work: 'Tarefas',
    projects: 'Projetos',
    noProjects: 'Nenhum projeto ainda.',
    projectWithoutSession: 'Sem conversa ainda',
    addProject: 'Adicionar projeto',
    openMenu: 'Abrir o menu',
    newRequest: 'Novo pedido',
    inboxTitle: 'Precisa de você',
    inboxKinds: {
      permission: 'permissão',
      question: 'pergunta',
      blocked: 'barrado pelo modo automático',
    },
    inboxWaiting: (since: string) => `espera ${since}`,
    inboxJustArrived: 'chegou agora',
    attentionCount: (count: number) =>
      count === 1 ? '1 pendência espera você' : `${count} pendências esperam você`,
    noAttention: 'Nada espera você',
    projectMenu: (name: string) => `Opções de ${name}`,
    projectMenuHeading: 'Projeto',
    conversations: 'Conversas',
    conversationsDescription: 'Retomar uma conversa que já existe no Claude Code.',
    removeProject: 'Remover projeto',
    removeProjectDescription: 'Tira o projeto do painel. Nada é apagado.',
    settings: 'Configurações',
    alerts: 'Avisos sonoros e notificações',
    alertsOn: 'Avisos ligados: o Mac toca e notifica quando um agente espera você',
    alertsOff: 'Avisos desligados',
    alertsFailed: 'Não deu para trocar os avisos.',
    waitingTitle: (count: number, title: string) => `(${count}) ${title}`,
  },

  flow: {
    states: FLOW_STATE_WORDS,
    assumed: 'suposto',
    inside: (count: number) => `${count} dentro`,
    dependsOn: 'Depende de',
    zoomIn: 'Aproximar',
    zoomOut: 'Afastar',
    fitAll: 'Enquadrar tudo',
    doneOf: (done: number, total: number) =>
      `${done} de ${total} ${done === 1 ? 'concluído' : 'concluídos'}`,
    counted: {
      running: (count: number) => `${count} rodando`,
      waiting: (count: number) => (count === 1 ? '1 espera você' : `${count} esperam você`),
      ready: (count: number) => (count === 1 ? '1 pode começar' : `${count} podem começar`),
      queued: (count: number) => `${count} na fila`,
      blocked: (count: number) => plural(count, 'bloqueado', 'bloqueados'),
      failed: (count: number) => (count === 1 ? '1 falhou' : `${count} falharam`),
    },
    interrupted: 'Interrompido',
    interruptedCount: (count: number) => plural(count, 'interrompido', 'interrompidos'),
    presentation: 'Apresentação',
    graph: 'Grafo',
    list: 'Lista',
    loadingGraph: 'Carregando o grafo…',
    sessionLanes: { skills: 'Skills', steps: 'Passos do agente', agents: 'Agentes' },
    noLane: 'Sem frente',
  },

  loops: {
    menu: 'Loops',
    menuDescription: 'O andamento de cada épico em execução.',
    title: (project: string) => `Loops de ${project}`,
    loading: 'Lendo os loops…',
    unavailable: 'Este projeto não tem a skill de loop.',
    empty: 'Nenhum loop neste projeto ainda.',
    allDone: 'Todos os loops deste projeto estão concluídos.',
    showDone: 'Mostrar concluídos',
    doneCount: (count: number) => plural(count, 'concluído', 'concluídos'),
    listLabel: 'Loops do projeto',
    status: {
      running: 'Rodando',
      stalled: (since: string) => `Parado ${since}`,
      stalledHint: (since: string) =>
        `O registro diz que o loop roda, mas a última batida foi ${since}.`,
      waiting: 'Pausado · espera você',
      paused: (since: string) => `Pausado ${since}`,
      pausedUnknown: 'Pausado',
      stalledUnknown: 'Parado',
      done: 'Concluído',
      planned: 'Planejado',
      none: 'Sem estado',
    },
    counts: (counts: { done: number; open: number; inProgress: number; blocked: number }) =>
      [
        plural(counts.done, 'pronto', 'prontos'),
        plural(counts.open, 'aberto', 'abertos'),
        `${counts.inProgress} em curso`,
        plural(counts.blocked, 'bloqueado', 'bloqueados'),
      ].join(' · '),
    mode: (mode: string) => `modo ${LOOP_MODE_WORDS[mode] ?? mode}`,
    modeName: (mode: string) => LOOP_MODE_WORDS[mode] ?? mode,
    modeControl: (mode: string) => `Modo · ${LOOP_MODE_WORDS[mode] ?? mode}`,
    changeMode: 'Trocar o modo',
    pause: 'Pausar o loop',
    pauseQuestion: 'O que o loop espera?',
    pauseHint:
      'A skill grava como pergunta aberta, que bloqueia o loop. Uma linha, sem barra vertical.',
    pauseDescription: 'O registro fica pausado até alguém retomar.',
    pausing: 'Pausando…',
    resume: 'Retomar o loop',
    resumeDescription:
      'O registro volta a rodando, com a batida de agora. Nenhum agente começa sozinho.',
    resumeItemsInProgress: (count: number) =>
      count === 1
        ? 'Há 1 item em curso. A skill só deixa outro agente assumir depois de alguns minutos sem batida.'
        : `Há ${count} itens em curso. A skill só deixa outro agente assumir depois de alguns minutos sem batida.`,
    resumeOnly: 'Só retomar',
    resumeAndAsk: 'Retomar e pedir ao agente',
    resuming: 'Retomando…',
    finished: {
      kind: 'Loop concluído',
      cardName: (title: string) => `Loop concluído: ${title}`,
      done: (count: number) => plural(count, 'item concluído', 'itens concluídos'),
      dropped: (count: number) => plural(count, 'descartado', 'descartados'),
      open: (count: number) => `${count} em aberto`,
      took: (duration: string) => `levou ${duration}`,
      openReport: 'Abrir o relatório',
      noReport: 'Relatório ainda não publicado',
      seeLoop: 'Ver o loop',
    },
    updated: (when: string) => `atualizado ${when}`,
    lastTick: (when: string) => `última batida ${when}`,
    limitDevelopers: (count: number) => `até ${count} em desenvolvimento`,
    limitPerLane: (count: number) => `${count} por frente`,
    limitReviewers: (count: number) => plural(count, 'revisor', 'revisores'),
    noLimits: 'sem limite de agentes',
    paused: 'O loop está pausado e espera você.',
    stalled: (since: string) => `Este loop parou sem ser fechado. A última batida foi ${since}.`,
    stalledNoTick: 'Este loop parou sem ser fechado.',
    questions: 'Perguntas abertas',
    questionsSummary: (open: number, blocking: number) =>
      `${plural(open, 'pergunta aberta', 'perguntas abertas')}, ${
        blocking === 1 ? '1 bloqueia' : `${blocking} bloqueiam`
      }`,
    showAllQuestions: 'Ver todas',
    showFewerQuestions: 'Ver menos',
    blocking: 'bloqueia',
    asked: (when: string) => `feita ${when}`,
    readyNow: 'Pode começar agora',
    goToActive: 'Ir para o que roda ou pode começar',
    unreadable: (count: number) =>
      count === 1
        ? '1 linha do registro não pôde ser lida.'
        : `${count} linhas do registro não puderam ser lidas.`,
    unreadableLoops: (count: number) =>
      count === 1 ? '1 registro não pôde ser lido.' : `${count} registros não puderam ser lidos.`,
    graphLabel: 'Grafo do loop',
    itemsLabel: 'Itens do loop',
    item: (number: string, title: string) => `${number} · ${title}`,
    detailTitle: 'Item do loop',
    detailState: 'Estado',
    detailLane: 'Frente',
    detailDependsOn: 'Depende de',
    detailBlocked: 'Por que está bloqueado',
    detailNothing: 'Nada',
    detailClose: 'Fechar o detalhe',
    markDone: 'Marcar como concluído',
    dropItem: 'Descartar item',
    reopenItem: 'Reabrir item',
    changing: 'Gravando…',
    runningHint: 'O loop está rodando agora. Peça ao agente que o conduz.',
    changeFailed: 'O registro do loop não mudou.',
    conclude: 'Concluir o loop',
    concludeNamed: (scope: string) => `Concluir o loop: ${scope}`,
    readingItems: 'Lendo os itens do loop…',
    concludeQuestion: (title: string) => `Dar ${title} como concluído?`,
    concludeOpenItems: (count: number) =>
      count === 1
        ? 'Este loop ainda tem 1 item aberto. Ele fica como está.'
        : `Este loop ainda tem ${count} itens abertos. Eles ficam como estão.`,
    concludeConfirm: 'Concluir',
    concluding: 'Concluindo…',
    reopen: 'Reabrir o loop',
    rowMenu: (title: string) => `Opções de ${title}`,
    cancel: 'Cancelar',
    drive: 'Tocar este loop com o agente',
    driveRequest: (scope: string) => `/workflow-loop resume o loop ${scope}`,
    notFound: 'Este loop não existe mais.',
    loadFailed: 'Não deu para ler o loop.',
    listFailed: 'Não deu para listar os loops.',
    backToList: 'Todos os loops',
    report: 'Relatório de entrega',
  },

  accounts: {
    open: 'Contas do Claude',
    title: 'Contas do Claude',
    intro:
      'A primeira conta da lista trabalha enquanto tem folga. Perto do limite da sessão, ou com o limite da semana atingido, o painel passa as sessões para a seguinte, sozinho.',
    orderLabel: 'Ordem de uso',
    machineAccount: 'Conta desta máquina',
    removedAccount: 'uma conta removida',
    nobodySignedIn: 'Ninguém entrou nesta conta ainda',
    availability: {
      available: 'Com folga',
      near_limit: 'Perto do limite',
      exhausted: 'No limite',
      unread: 'Sem leitura ainda',
    },
    sessionWindow: 'Sessão de 5 h',
    weekWindow: 'Semana',
    otherWindow: 'Limite de uso',
    used: (percent: number) => `${percent}% usada`,
    backAt: (when: string) => `volta ${when}`,
    atClock: (clock: string) => `às ${clock}`,
    atDayAndClock: (day: string, clock: string) => `${day} às ${clock}`,
    limitReached: 'Limite atingido',
    usingOverage: 'Gastando créditos de uso',
    use: (label: string) => `Usar ${label}`,
    moveUp: (label: string) => `Subir ${label}`,
    moveDown: (label: string) => `Descer ${label}`,
    check: (label: string) => `Conferir ${label}`,
    checking: 'Conferindo…',
    remove: (label: string) => `Remover ${label}`,
    removeTitle: 'Remover a conta',
    removeQuestion: (label: string) =>
      `Remover a conta ${label}? O login feito nela é apagado. As suas skills e conversas ficam.`,
    removeConfirm: 'Remover',
    removing: 'Removendo…',
    cancel: 'Cancelar',
    projects: (label: string) => `Projetos em que ${label} pode trabalhar`,
    everyProject: 'Todos os projetos',
    onlySome: 'Só nos projetos marcados',
    projectsScope: 'Onde esta conta trabalha',
    rename: (label: string) => `Nome de ${label}`,
    saveName: 'Gravar o nome',
    newName: 'Nome da conta',
    add: 'Adicionar conta',
    adding: 'Adicionando…',
    changeFailed: 'A conta não mudou.',
    addFailed: 'Não deu para adicionar a conta.',
    howToSignIn: (label: string) => `Como entrar na conta ${label}`,
    stepTerminal: 'Abra um terminal.',
    stepCommand: 'Rode este comando:',
    copyCommand: 'Copiar comando',
    commandCopied: 'Comando copiado.',
    copyFailed: 'Não deu para copiar. Selecione o comando e copie.',
    stepSignIn: (label: string) => `O Claude Code abre e pede o login. Entre com a conta ${label}.`,
    stepCheck: (label: string) => `Feche o Claude Code e clique em Conferir ${label}.`,
    signInHere: 'Ou entre pelo terminal do painel, na configuração da máquina',
    noSecrets: 'O painel não vê nem guarda a senha ou o token desta conta.',
    mcpAgain:
      'Servidores MCP adicionados no seu usuário precisam ser adicionados de novo nesta conta.',
    cautionCode:
      'O código dos projetos em que uma conta trabalha passa por ela. Numa conta pessoal, confira a opção de treino da conta e a regra da sua empresa.',
    cautionTerms:
      'Os termos do Claude não tratam da troca de conta ao atingir um limite. Ligar a troca automática é uma decisão sua.',
    switching: 'Troca de conta',
    switchAlone: 'Trocar de conta sozinho',
    threshold: 'Trocar quando a sessão de 5 h passar de',
    percent: (value: number) => `${value}%`,
    inUseName: (label: string) => `Conta em uso: ${label}`,
    usageStates: {
      near_limit: 'perto do limite',
      at_limit: 'no limite',
      overage: 'gastando créditos de uso',
    },
    usageUnread: 'Consumo ainda não lido',
    usageNotInformed: 'A conta não informou o consumo.',
    readUsage: 'Ler consumo',
    readingUsage: 'Lendo…',
    readUsageFailed: 'Não deu para ler o consumo.',
    readAgo: (minutes: number) =>
      minutes < MINUTES_PER_HOUR
        ? `lido há ${minutes} min`
        : `lido há ${Math.floor(minutes / MINUTES_PER_HOUR)} h`,
    sessionAccount: (label: string) => `conta ${label}`,
    detailsRow: 'Conta',
    limitOf: { session: 'da sessão', week: 'da semana', usage: 'de uso' },
    movedByLimit: (to: string, from: string, limit: string, back: string | null) =>
      `O painel passou esta sessão para a conta ${to}: a conta ${from} atingiu o limite ${limit}${
        back === null ? '' : `, que volta às ${back}`
      }.`,
    movedNearLimit: (to: string, from: string, limit: string, back: string | null) =>
      `O painel passou esta sessão para a conta ${to}: a conta ${from} está perto do limite ${limit}${
        back === null ? '' : `, que volta às ${back}`
      }.`,
    movedBack: (to: string) => `A sessão voltou para a conta ${to}, que tem folga de novo.`,
    movedNotAvailable: (to: string, from: string) =>
      `O painel passou esta sessão para a conta ${to}: a conta ${from} não pode mais trabalhar neste projeto.`,
    turnStoppedByLimit: 'Turno parado pelo limite da conta · continua em outra conta',
    allExhausted: 'Todas as contas estão no limite.',
    allExhaustedUntil: (clock: string) =>
      `Todas as contas estão no limite. A primeira volta às ${clock}.`,
  },

  pendings: {
    kinds: {
      review_requested: 'Revisão pedida a você',
      changes_requested: 'Mudança pedida',
      pipeline_failed: 'Pipeline falhou',
      conflicts: 'Conflito com a base',
      ready_to_merge: 'Aprovada e verde: pode mesclar',
      card_rejected: 'Card rejeitado',
      card_to_move: 'Card atrás do código',
      loop_paused: 'Loop pausado',
      source_failed: 'Fonte fora do ar',
    },
    openThreads: (count: number) => plural(count, 'thread aberta', 'threads abertas'),
    sources: { code: 'revisões', tasks: 'tarefas', loops: 'loops' },
    openAtSource: 'Abrir na origem',
    openLoop: 'Abrir o loop',
    ask: 'Pedir a um agente',
    askAbout: (reference: string) => `Pedir a um agente: ${reference}`,
    resolve: 'Dar como resolvida',
    resolveNamed: (reference: string) => `Dar como resolvida: ${reference}`,
    resolveHint: 'Sai da lista. Volta sozinha se mudar.',
    resolveFailed: 'Não deu para dar como resolvida.',
    resolvedCount: (count: number) => plural(count, 'resolvida', 'resolvidas'),
    restore: 'Trazer de volta',
    restoreNamed: (reference: string) => `Trazer de volta: ${reference}`,
    restoreFailed: 'Não deu para trazer de volta.',
    stale: 'da última leitura',
    checkAgain: 'Conferir de novo',
    checkNow: 'Conferir as fontes agora',
    checking: 'Conferindo as fontes…',
    checkFailed: 'Não deu para conferir as fontes.',
    requests: {
      review_requested: (reference: string, url: string) => `Revisa a ${reference}: ${url}`,
      open_threads: (reference: string, url: string) =>
        `Responde as threads abertas da ${reference}: ${url}`,
      changes_requested: (reference: string, url: string) =>
        `Faz as mudanças pedidas na ${reference}: ${url}`,
      pipeline_failed: (reference: string, url: string) =>
        `Conserta a pipeline da ${reference}: ${url}`,
      conflicts: (reference: string, url: string) => `Resolve o conflito da ${reference}: ${url}`,
      ready_to_merge: (reference: string, url: string) => `Mescla a ${reference}: ${url}`,
      card_rejected: (reference: string, title: string, url: string) =>
        `Retoma o card ${reference} — ${title}: ${url}`,
      card_to_move: (reference: string, title: string) =>
        `Move o card ${reference} — ${title} para a coluna certa.`,
      loop_paused: (reference: string) => `/workflow-loop resume o loop ${reference}`,
    },
    sessionFailed: 'Sessão parou com erro',
    openSession: 'Abrir a sessão',
    accountSignedOut: 'Conta sem login',
    signIn: (label: string) => `Entrar na conta ${label}`,
    panelGroup: 'Do painel',
    watchLabel: 'Conferir as fontes sozinho',
    watchNote: 'O painel lê suas revisões, cards e loops de tempo em tempo. Ele só lê.',
    watchEvery: (minutes: number) =>
      minutes === 0 ? 'nunca' : minutes === 60 ? 'a cada hora' : `a cada ${minutes} min`,
    inBackground: (count: number) => `${count} em segundo plano`,
    backgroundGroup: 'Em segundo plano',
    backgroundStates: {
      running: 'Rodando',
      completed: 'Concluído',
      failed: 'Falhou',
      stopped: 'Parado',
    },
  },

  unknownProject: {
    title: 'Projeto não encontrado',
    description: 'Ele pode ter sido removido do painel.',
  },

  work: {
    title: 'Tarefas',
    noProjects: 'Adicione um projeto para ver as tarefas dele.',
    unavailable: 'Este projeto não tem a skill de fila configurada.',
    neverCollected: 'Ainda não coletei as tarefas deste projeto.',
    refresh: (project: string) => `Atualizar tarefas de ${project}`,
    refreshing: 'Coletando… costuma levar cerca de um minuto.',
    collected: (when: string) => `coletado ${when}`,
    loading: 'Lendo a última coleta…',
    loadFailed: 'Não deu para ler as tarefas.',
    refreshFailed: 'A coleta falhou.',
    sources: { tasks: 'Board', code: 'Revisões' },
    sourceFailed: (source: string) => `${source}: a fonte falhou.`,
    sourceNotConfigured: 'Fonte não configurada',
    presentation: 'Apresentação',
    list: 'Lista',
    board: 'Quadro',
    others: 'Outros',
    noItems: 'Nenhum card nesta coleta.',
    table: (project: string) => `Tarefas de ${project}`,
    columnKey: 'Card',
    columnTitle: 'Título',
    columnStatus: 'Estado',
    columnUpdated: 'Atualizado',
    columnAction: 'Pedir',
    parent: (key: string) => `parte de ${key}`,
    pendingSubtasks: (count: number) =>
      count === 1 ? '1 subtarefa pendente' : `${count} subtarefas pendentes`,
    noDescription: 'sem descrição',
    queued: 'na fila',
    reviews: (project: string) => `Revisões abertas de ${project}`,
    noReviews: 'Nenhuma revisão aberta.',
    reviewNumber: (number: number) => `#${number}`,
    draft: 'Rascunho',
    youReview: 'Você revisa',
    pipelines: PIPELINE_WORDS,
    askAction: 'Pedir a um agente',
    requestText: (key: string, title: string, url: string | null) =>
      url === null ? `${key} — ${title}` : `${key} — ${title}\n${url}`,
    homeCount: (project: string, count: number) => `${project}: ${plural(count, 'card', 'cards')}`,
    homeLabel: 'Tarefas',
  },

  board: {
    moveTo: 'Mover para…',
    details: 'Ver detalhes',
    menu: (key: string) => `Opções de ${key}`,
    action: (label: string, key: string) => `${label}: ${key}`,
    card: (key: string, title: string) => `${key}, ${title}`,
    nowhereToGo: 'Deste estado a skill não move o card.',
    closed: COLUMN_CLOSED_WORDS,
    blockedBy: BOARD_BLOCK_WORDS,
    claimOnly: (from: string, to: string) =>
      `Neste board a skill sabe só assumir um card: de ${from} para ${to}.`,
    rulesFailed: 'Não deu para ler as regras do board. Por isso, mover está desligado.',
    moved: (key: string, status: string) => `${key} está em "${status}" no board.`,
    drag: {
      pickedUp: (card: string) => `Você pegou o card ${card}.`,
      over: (card: string, column: string) => `Solte para mover ${card} para ${column}.`,
      notHere: (card: string, column: string) => `${card} não pode ir para ${column}.`,
      dropped: (card: string, column: string) =>
        `Confirme na janela para mover ${card} para ${column}.`,
      cancelled: (card: string) => `${card} ficou onde estava.`,
    },
    actionsProblem: {
      title: (file: string) => `O arquivo ${file} tem algo que o painel não entendeu.`,
      not_readable: (detail: string) => `Não deu para ler o arquivo: ${detail}`,
      invalid_action: (position: number, detail: string) => `Ação ${position}: ${detail}`,
      unknown_icon: (position: number, icon: string) =>
        `Ação ${position}: o ícone "${icon}" não existe. Ficou o ícone padrão.`,
      too_many_actions: (limit: number, written: string) =>
        `O arquivo tem ${written} ações. O painel mostra as ${limit} primeiras.`,
    },
  },

  moveCard: {
    title: (key: string) => `Mover ${key}`,
    current: 'Está em',
    destination: 'Mover para',
    whatHappens: (key: string, from: string, to: string) =>
      `${key} sai de "${from}" e vai para "${to}".`,
    outward: 'A mudança é escrita no board na hora. Quem usa o board vê.',
    assigns: 'A skill também põe o card no seu nome, se ele estiver sem responsável.',
    checking: 'Conferindo com a skill…',
    confirmed: 'A skill conferiu: este passo existe.',
    willCheck: 'A skill confere o passo na hora de mover.',
    checkFailed: 'Não deu para conferir com a skill.',
    cancel: 'Cancelar',
    confirm: (to: string) => `Mover para ${to}`,
    moving: 'Movendo…',
    failed: 'O card não se moveu.',
    stopped: (status: string) => `O card parou em "${status}", antes do destino.`,
    stoppedUnknown:
      'O card parou antes do destino, e o board não respondeu em que estado ele está.',
    steps: (steps: string) => `Passos dados: ${steps}.`,
    needsFields: (fields: string) => `Campos que faltam no card: ${fields}.`,
    refusals: MOVE_REFUSAL_WORDS,
    movedMeanwhile: (status: string) => `No board, este card já está em "${status}".`,
  },

  workItem: {
    back: 'Todas as tarefas',
    loading: 'Lendo o card…',
    loadFailed: 'Não deu para ler o card.',
    notFound: 'O board não respondeu por este card, e a última coleta não o tem.',
    openAtSource: 'Abrir no board',
    notLive: (when: string) =>
      `O board não respondeu agora. Isto é o que a última coleta, ${when}, trouxe.`,
    readAt: (when: string) => `lido no board ${when}`,
    readAgain: 'Ler de novo',
    reading: 'Lendo…',
    owner: (name: string) => `com ${name}`,
    description: 'Descrição',
    noDescription: 'O card não tem descrição.',
    family: 'Pai e filhos',
    parent: 'Pai',
    children: 'Filhos',
    noFamily: 'Este card não tem pai nem filhos.',
    code: 'Branch e revisão',
    noCode: 'Nenhuma revisão liga a este card.',
    inRegistry: (review: string) => `Entrega registrada na revisão #${review}`,
    branch: (name: string) => `branch ${name}`,
    sessions: 'Sessões que citam este card',
    noSessions: 'Nenhum pedido citou este card ainda.',
    lastRequest: (when: string) => `último pedido ${when}`,
    requestCount: (count: number) => plural(count, 'pedido', 'pedidos'),
    hours: 'Horas lançadas',
    hoursTotal: (hours: string) => `${hours} h no total`,
    hoursEntry: (hours: string) => `${hours} h`,
    hoursLoading: 'Lendo as horas…',
    hoursFailed: 'Não deu para ler as horas lançadas.',
    hoursUnavailable: 'Este projeto não lê horas lançadas para este card.',
    noHours: 'Nenhuma hora lançada.',
    hoursInRegistry: 'No registro de entregas',
    deliverables: 'Entregáveis',
    noDeliverables: 'Nenhuma sessão deste card entregou algo ainda.',
  },

  deliveries: {
    title: (project: string) => `Entregas em voo de ${project}`,
    measure: (project: string) => `Medir entregas de ${project}`,
    measuring: 'Medindo na hospedagem de código…',
    measured: (when: string) => `medido ${when}`,
    whatItDoes:
      'Medir lê cada revisão na hospedagem de código, busca as branches com git fetch e atualiza o registro local de entregas. Nada é escrito fora da máquina.',
    never: 'Ainda não medi as entregas deste projeto.',
    none: 'Nenhuma entrega em voo.',
    untitled: 'Revisão sem título lido',
    loadFailed: 'Não deu para ler as entregas.',
    measureFailed: 'A medição falhou.',
    stages: DELIVERY_STAGE_WORDS,
    missing: (what: string) => `Falta: ${what}`,
    turnOf: (who: string) => `vez de ${who}`,
    myTurn: 'sua vez',
    hours: (hours: string) => `${hours} h lançadas`,
    card: (key: string) => `card ${key}`,
    actions: {
      update_base: (behind: number | null) =>
        behind === null
          ? 'atualizar com a base'
          : `atualizar com a base (${plural(behind, 'commit', 'commits')} atrás)`,
      move_card: (to: string | null) =>
        to === null ? 'mover o card' : `mover o card para "${to}"`,
      others: DELIVERY_ACTION_WORDS,
    },
    problem: (what: string) => `A medição desta entrega falhou: ${what}`,
  },

  skills: {
    listLabel: 'Skills do projeto',
    project: 'do projeto',
    personal: 'pessoal',
  },

  setup: {
    menu: 'Configuração',
    menuDescription: 'O que falta nesta máquina, a política de permissão e o adaptador do projeto.',
    title: (project: string) => `Configuração de ${project}`,
    tabs: 'Partes da configuração',
    stepsTab: 'Passos',
    connectionsTab: 'Conexões',
    terminalTab: 'Terminal',
    stepsLabel: 'Passos da configuração',
    checking: 'Conferindo a máquina…',
    checkAgain: 'Conferir de novo',
    checked: (when: string) => `conferido ${when}`,
    unavailable: 'Este projeto não tem a skill de configuração.',
    allReady: 'Tudo pronto para trabalhar.',
    missing: (count: number) =>
      count === 1 ? 'Falta 1 passo para trabalhar.' : `Faltam ${count} passos para trabalhar.`,
    stepNames: {
      tools: 'Ferramentas',
      keys: 'Chaves',
      identity: 'Quem é você',
      notes: 'Notas pessoais',
      proof: 'Prova',
    },
    stepStates: {
      unknown: 'Não conferido',
      ready: 'Pronto',
      missing: 'Falta fazer',
      optional: 'Opcional',
    },
    required: 'Falta para trabalhar',
    optional: 'Opcional',
    toolsReady: 'Nenhuma ferramenta falta nesta máquina.',
    noFix: 'A skill não disse como consertar.',
    runInTerminal: 'Abrir no terminal',
    runInTerminalFor: (item: string) => `Abrir no terminal: ${item}`,
    keysIntro:
      'O valor vai direto desta tela para o arquivo de chaves do projeto. Ele não passa por agente nem fica no painel.',
    keysFile: 'Arquivo das chaves',
    keysNone: 'Este projeto não pede nenhuma chave.',
    keyPresent: 'gravada',
    keyMissing: 'falta',
    keyValue: (name: string) => `Valor de ${name}`,
    keySave: 'Gravar',
    keySaveFor: (name: string) => `Gravar ${name}`,
    keySaving: 'Gravando…',
    keyReplace: 'Trocar',
    keyReplaceFor: (name: string) => `Trocar ${name}`,
    keyCancel: 'Cancelar',
    keyUseDefault: 'Usar o padrão do ambiente local',
    keyUseDefaultFor: (name: string) => `Usar o padrão do ambiente local em ${name}`,
    keySaved: (name: string) => `${name} gravada.`,
    keyFailed: (name: string) => `${name} não foi gravada. O campo foi limpo: digite de novo.`,
    fileRefusals: {
      not_ignored:
        'O git não ignora este arquivo, então o que for gravado nele pode ir parar num commit. Ponha o arquivo no .gitignore e confira de novo.',
      outside_project: 'O arquivo aponta para fora da pasta do projeto. O painel não grava ali.',
      not_a_repository:
        'A pasta do projeto não é um repositório git, e nada diz que o arquivo é particular. O painel não grava ali.',
    },
    detailsFailed: 'Não deu para ler as chaves, a identidade e as notas.',
    noAdapter: 'Este projeto não tem o adaptador do time (.claude/projeto.json).',
    identityIntro:
      'As skills usam isto para saber quais revisões, cards e branches são seus. Fica só nesta máquina.',
    identityLogin: (provider: string) => `Usuário no ${provider}`,
    identityEmails: 'E-mails dos seus commits',
    identityEmailsHint: 'Um por linha.',
    identityFound: 'Preenchido com o que foi achado nesta máquina. Confira antes de gravar.',
    identitySave: 'Gravar identidade',
    identitySaving: 'Gravando…',
    identitySaved: 'Identidade gravada.',
    identityFailed: 'A identidade não foi gravada.',
    notesIntro:
      'Estas linhas das suas notas mandam as skills fazer o contrário da regra do time. Você decide o que fazer com cada uma.',
    notesNone: 'Nenhuma nota sua contradiz as regras do time.',
    noteRule: 'Regra do time',
    noteWhere: (file: string, line: number) => `${file}, linha ${String(line)}`,
    noteRemove: 'Remover a linha',
    noteRemoveFor: (line: number) => `Remover a linha ${String(line)}`,
    noteMove: 'Mover para as notas pessoais',
    noteMoveFor: (line: number) => `Mover a linha ${String(line)} para as notas pessoais`,
    noteKeep: 'Para manter, não faça nada.',
    noteGlobal:
      'Esta linha está no seu arquivo global, que vale em todos os projetos. O painel não mexe nele: se quiser mudar, edite você.',
    noteFailed: 'A nota não mudou.',
    proofIntro:
      'A prova é uma leitura de verdade em cada fonte do projeto. Nada é escrito em lugar nenhum.',
    proofRun: 'Conferir as conexões',
    proofRunning: 'Conferindo as conexões…',
    proofSeeAll: 'Ver as conexões',
    next: 'Próximo passo',
    nextTasks: 'Ver as tarefas',
    nextRequest: 'Fazer um pedido',
    solve: 'Resolver com o agente',
    solving: 'Abrindo a sessão…',
    solveRequest: '/setup-project',
    solveHint:
      'Para o que não cabe nestes passos, um agente roda a skill de configuração com você.',
    failed: 'Não deu para conferir a máquina.',
    solveFailed: 'O pedido não chegou ao serviço.',
  },

  guided: {
    setting: 'Modo guiado',
    settingDescription:
      'Para quem não programa: pedidos por formulário, o andamento em palavras comuns e botões grandes para responder. Os detalhes técnicos ficam escondidos.',
    did: {
      read: (count: number) => (count === 1 ? 'leu 1 arquivo' : `leu ${count} arquivos`),
      search: (count: number) => (count === 1 ? 'fez 1 busca' : `fez ${count} buscas`),
      change: (count: number) => (count === 1 ? 'mudou 1 arquivo' : `mudou ${count} arquivos`),
      command: (count: number) => (count === 1 ? 'rodou 1 comando' : `rodou ${count} comandos`),
      web: (count: number) =>
        count === 1 ? 'consultou a internet' : `consultou a internet ${count} vezes`,
      plan: () => 'organizou os passos',
      ask: (count: number) => (count === 1 ? 'fez 1 pergunta' : `fez ${count} perguntas`),
      other: (count: number) => (count === 1 ? 'usou 1 ferramenta' : `usou ${count} ferramentas`),
    },
    progress: (parts: string) => `O agente ${parts}.`,
    failed: (count: number) =>
      count === 1 ? '1 coisa não deu certo' : `${count} coisas não deram certo`,
    doing: {
      read: 'Lendo um arquivo há',
      search: 'Buscando há',
      change: 'Mudando um arquivo há',
      command: 'Rodando um comando há',
      web: 'Consultando a internet há',
      plan: 'Organizando os passos há',
      ask: 'Esperando a sua resposta há',
      other: 'Trabalhando há',
    },
    requesting: 'Pensando…',
    compacting: 'Organizando a memória da conversa…',
    hook: 'Preparando o próximo passo…',
    helper: (task: string) => `Um ajudante: ${task}`,
    willDo: {
      command: 'O agente vai rodar um comando no seu computador.',
      createFile: (name: string) => `O agente vai criar ou substituir o arquivo ${name}.`,
      changeFile: (name: string) => `O agente vai mudar o arquivo ${name}.`,
      openPage: 'O agente vai abrir uma página da internet.',
      searchWeb: 'O agente vai buscar na internet.',
      useService: (tool: string, service: string) =>
        `O agente vai usar a ferramenta ${tool} do serviço ${service}.`,
      useTool: (tool: string) => `O agente vai usar a ferramenta ${tool}.`,
    },
    blockedBecause: 'O modo automático barrou esta ação porque ela pode ser arriscada.',
    allow: 'Sim, pode',
    deny: 'Não',
    allowBlocked: 'Deixar fazer mesmo assim',
    keepBlocked: 'Manter barrado',
    technicalDetails: 'Ver os detalhes técnicos',
    commonRequests: 'Pedidos comuns',
    requestDescription:
      'Escolha um pedido comum, ou escreva o que você precisa com as suas palavras.',
    commonRequestsHint: 'Escolha um pedido e preencha o que ele pede.',
    fields: {
      key: 'Chave do card',
      title: 'Título',
      url: 'Endereço do card',
    },
    fieldHints: {
      key: 'Como aparece no board, por exemplo LOJA-27.',
      title: 'Uma frase que diga o que é.',
      url: 'O endereço que abre o card no navegador.',
    },
    details: 'Mais detalhes (opcional)',
    preview: 'O que vai para o agente',
    send: 'Enviar pedido',
    sending: 'Enviando…',
    back: 'Voltar',
    sendFailed: 'O pedido não chegou ao serviço.',
    otherRequest: 'Ou escreva do seu jeito:',
    turnDone: 'Pronto',
    turnStopped: 'Parado por você',
    turnFailed: 'Algo deu errado e o agente parou.',
    and: ' e ',
  },

  adapter: {
    section: 'Adaptador do time',
    sectionLoading: 'Lendo o adaptador…',
    sectionFailed: 'Não deu para ler o adaptador.',
    fileExists: (file: string) => `O projeto tem o ${file}.`,
    fileMissing: (file: string) =>
      `O projeto ainda não tem o ${file}. Sem ele, as skills não sabem onde moram o board, as revisões e as horas.`,
    noSchema: (file: string) =>
      `As skills deste projeto não trazem o esquema do adaptador (${file}). Sem ele, o painel não escreve o arquivo: não há como saber o que cada campo pode ser.`,
    create: 'Criar o adaptador',
    edit: 'Editar o adaptador',
    fileProblem: 'O arquivo não é um JSON válido. Conserte à mão antes de editar pela tela.',
    schemaProblem: 'O esquema do adaptador não pôde ser lido.',
    title: (project: string) => `Adaptador de ${project}`,
    intro:
      'Cada passo é um bloco do adaptador. Só entra no arquivo o que você preencher. Antes de gravar, o painel mostra o arquivo inteiro.',
    backToSetup: 'Configuração do projeto',
    steps: 'Passos',
    general: 'Geral',
    review: 'Conferir e gravar',
    previous: 'Anterior',
    next: 'Próximo',
    noValue: 'Sem valor',
    yes: 'Sim',
    no: 'Não',
    linesHint: 'Um por linha.',
    jsonHint: 'Este campo é editado como JSON.',
    jsonInvalid: 'Isto não é um JSON válido. O campo fica com o valor anterior.',
    required: 'obrigatório',
    previewTitle: 'O arquivo que vai ser gravado',
    previewLoading: 'Montando o arquivo…',
    previewFailed: 'Não deu para montar o arquivo.',
    kept: (keys: string) => `Ficam como estão, porque o esquema não as descreve: ${keys}.`,
    invalidTitle: 'Falta corrigir antes de gravar',
    invalidKinds: {
      required: 'é obrigatório',
      wrong_type: 'não tem o tipo que o esquema pede',
      not_allowed: 'não é um dos valores que o esquema aceita',
    },
    write: 'Gravar o adaptador',
    confirmTitle: 'Gravar o adaptador',
    confirmText: (file: string) =>
      `O painel grava ${file} com o texto acima. O arquivo é versionado: a mudança aparece no git do projeto, para você revisar e enviar.`,
    confirm: 'Gravar',
    writing: 'Gravando…',
    cancel: 'Cancelar',
    written: (file: string) => `${file} gravado.`,
    writeFailed: 'O adaptador não foi gravado.',
    changedOnDisk:
      'O arquivo mudou no disco desde que a página abriu. Leia de novo antes de gravar.',
    readAgain: 'Ler de novo',
  },

  policy: {
    title: 'Política de permissão',
    loading: 'Lendo a política do projeto…',
    failed: 'Não deu para ler a política do projeto.',
    none: 'Este projeto não declara uma política. As sessões começam no modo padrão do painel.',
    howToDeclare: (file: string) =>
      `Para declarar, o projeto escreve o bloco "permissions" em ${file}, versionado com o código.`,
    file: 'Arquivo',
    initialMode: 'Modo inicial',
    initialModeNone: 'O modo padrão do painel',
    initialModeNote: 'Toda sessão nova deste projeto começa neste modo.',
    deny: 'Sempre barrado',
    denyNone: 'Nenhuma regra.',
    denyNote:
      'Vale em todo modo. Nem "Permitir sempre", nem o modo automático, nem uma aprovação passam por cima.',
    nextStart: 'Uma mudança no arquivo vale a partir do próximo início do agente.',
    problems: 'O que não vale',
    problemKinds: {
      not_readable: 'O arquivo não pôde ser lido.',
      invalid_permissions: 'O bloco "permissions" não é um objeto.',
      invalid_mode: (detail: string) => `"${detail}" não é um modo que o painel conhece.`,
      invalid_rule: (position: number | null, detail: string) =>
        position === null
          ? 'As regras precisam ser uma lista.'
          : `A regra ${position} ("${detail}") não é uma regra.`,
      too_many_rules: (count: number) => `O arquivo tem ${count} regras. Valem as 100 primeiras.`,
    },
  },

  connections: {
    label: 'Conexões do projeto',
    sources: {
      code: 'Revisões',
      tasks: 'Tarefas',
      time_tracking: 'Horas',
      design: 'Desenho',
    },
    states: {
      ok: 'Respondeu',
      error: 'Falhou',
      not_configured: 'Não configurada',
    },
    never: 'Ninguém conferiu as conexões ainda.',
    check: 'Conferir agora',
    checking: 'Conferindo…',
    checked: (when: string) => `conferido ${when}`,
    failed: 'Não deu para conferir as conexões.',
    unavailable: 'Este projeto não tem a skill que lê as fontes.',
    notConfigured: 'O projeto não declara esta fonte.',
    missingKey: (key: string) => `Falta a chave ${key}.`,
    refusedKey: (key: string) => `A fonte recusou a chave ${key}. Grave outra.`,
    certificate:
      'O Python das skills recusou o certificado da rede. Escolha outro Python na configuração da máquina.',
    goToKey: (key: string) => `Gravar ${key}`,
    goToMachine: 'Escolher o Python',
  },

  terminal: {
    screenLabel: (command: string) => `Terminal: ${command}`,
    purposeOnly:
      'Este terminal só roda o que o painel propõe: entrar numa conta e instalar o que falta. Cada abertura fica registrada, sem o que foi digitado.',
    none: 'Nenhum comando aberto.',
    noneHint: 'Abra um comando pelos passos da configuração.',
    opening: 'Abrindo o terminal…',
    openFailed: 'O terminal não abriu.',
    running: 'Rodando',
    finished: 'Terminou sem erro',
    finishedWithError: (code: number) => `Terminou com o código ${String(code)}`,
    disconnected: 'A ligação com o terminal caiu',
    close: 'Fechar o terminal',
    again: 'Rodar de novo',
    leaveHint: 'F6 sai do terminal. Sair desta tela fecha o comando.',
    history: 'Aberturas registradas',
    historyNone: 'Nenhuma abertura registrada ainda.',
    historyFailed: 'Não deu para ler o registro.',
    ends: {
      running: 'aberto agora',
      exited: (code: number) => `terminou com o código ${String(code)}`,
      panel_closed: 'fechado na tela',
      service_stopped: 'fechado com o serviço',
    },
  },

  machine: {
    title: 'Configuração desta máquina',
    open: 'Configuração da máquina',
    checking: 'Conferindo a máquina…',
    failed: 'Não deu para conferir a máquina.',
    stepNames: {
      claude: 'Claude Code',
      projects: 'Projetos',
      alerts: 'Avisos',
      python: 'Python das skills',
    },
    claudeFound: (version: string) => `Claude Code ${version}`,
    claudeFoundWithoutVersion: 'Claude Code instalado',
    claudeMissing: 'O Claude Code não foi encontrado nesta máquina.',
    claudeInstall: 'Como instalar o Claude Code',
    claudeInstallUrl: 'https://code.claude.com/docs/en/setup',
    accountsLabel: 'Contas',
    signIn: 'Entrar no terminal',
    signInFor: (account: string) => `Entrar na conta ${account} no terminal`,
    signInNote:
      'O login é feito por você, no Claude Code. O painel não vê nem guarda a senha ou o token.',
    checkAccount: 'Conferir',
    checkAccountFor: (account: string) => `Conferir a conta ${account}`,
    checkAccountFailed: 'Não deu para conferir a conta.',
    moreAccounts: 'Contas do Claude',
    projectsFolder: 'Pasta dos projetos',
    projectsFolderHint: 'É onde o painel começa a procurar quando você adiciona um projeto.',
    projectsChange: 'Trocar a pasta',
    projectsChoose: 'Usar esta pasta',
    projectsChoosing: 'Gravando…',
    projectsChooseTitle: 'Escolher a pasta dos projetos',
    projectsChooseDescription: 'Abra a pasta em que os seus projetos ficam.',
    projectsFailed: 'A pasta não foi gravada.',
    projectsReady: 'Projetos com as skills do time, nesta pasta',
    projectsNone: 'Nenhuma subpasta desta pasta tem o adaptador do time (.claude/projeto.json).',
    projectAdd: 'Adicionar',
    projectAddFor: (name: string) => `Adicionar ${name}`,
    projectAdding: 'Adicionando…',
    projectAdded: 'no painel',
    projectAddFailed: 'O projeto não foi adicionado.',
    projectSetup: (name: string) => `Configurar ${name}`,
    python: (version: string) => `Python ${version}`,
    pythonInUse: 'Python que roda as skills',
    pythonNotFound: (name: string) => `O Python configurado (${name}) não foi encontrado.`,
    pythonTooOld: 'antigo demais para as skills',
    pythonHint:
      'Numa rede que troca o certificado das conexões, um Python novo recusa o certificado e a leitura das fontes falha. O Python do sistema costuma aceitar.',
    pythonFailed: 'O Python não foi trocado.',
  },

  removeProject: {
    title: 'Remover projeto',
    description: (name: string) =>
      `O projeto "${name}" sai do painel. As conversas continuam no disco, e nada é apagado da pasta.`,
    confirm: 'Remover do painel',
    removing: 'Removendo…',
    cancel: 'Cancelar',
    failed: 'Não deu para remover o projeto.',
  },

  settings: {
    title: 'Configurações',
    defaultMode: 'Modo padrão dos agentes',
    defaultModeHint: 'Vale para as sessões novas e troca o modo das que já existem.',
    modeDescriptions: PERMISSION_MODE_DESCRIPTIONS,
    alertsTitle: 'Avisos',
    alertsToggle: 'Avisar quando um agente espera você',
    alertsToggleDescription: 'O Mac toca e mostra uma notificação, mesmo com esta aba fechada.',
    testAlert: 'Testar aviso',
    testAlertSent: 'Aviso enviado.',
    testAlertFailed: 'O aviso de teste não saiu.',
    profilesTitle: 'Perfis de tarefa',
    profilesHelp:
      'Tarefa complexa: implementar, revisar, investigar. Tarefa simples: lançar horas, consultar a fila, pequenos ajustes.',
    profilesSubagents:
      'O agente do projeto escolhe, entre estes dois níveis, o de cada subagente que lança. Quando o arquivo do tipo de agente já define modelo ou esforço, vale o arquivo.',
    profileNames: PROFILE_NAMES,
    profileModel: (profile: string) => `Modelo da ${profile.toLowerCase()}`,
    profileEffort: (profile: string) => `Esforço da ${profile.toLowerCase()}`,
    defaultProfile: 'Perfil padrão dos pedidos novos',
    saveFailed: 'Não deu para gravar a configuração.',
  },

  engine: {
    profiles: PROFILE_LABELS,
    profileTags: PROFILE_TAGS,
    effortTags: { complex: 'tarefa complexa', simple: 'tarefa simples' },
    effortHints: {
      low: 'Consulta e ajuste pequeno',
      medium: 'Tarefa simples',
      high: 'Tarefa complexa',
      xhigh: 'Trabalho longo e difícil',
      max: 'O problema mais difícil',
    },
    button: 'Motor',
    buttonName: (model: string, effort: string) => `Motor: ${model} · ${effort}`,
    nextRequestOnly: 'Vale para o próximo pedido.',
    model: 'Modelo',
    effort: 'Esforço',
    defaultModel: 'Padrão do Claude Code',
    defaultEffort: 'Padrão do modelo',
    defaultShort: 'padrão',
    requestedVersusObserved: (requested: string, observed: string) =>
      `pedido: ${requested} · em uso: ${observed}`,
  },

  history: {
    title: 'Histórico de conversas',
    description:
      'Conversas do Claude Code que já existem neste projeto. Escolha uma para seguir com ela no painel.',
    search: 'Buscar conversa',
    searchPlaceholder: 'Título ou primeira mensagem',
    listLabel: 'Conversas do projeto',
    loading: 'Carregando as conversas…',
    loadFailed: 'Não deu para listar as conversas.',
    emptyTitle: 'Este projeto ainda não tem conversa',
    emptyDescription: 'As conversas do Claude Code feitas nesta pasta aparecem aqui.',
    noMatch: 'Nenhuma conversa bate com a busca.',
    adopted: 'Já está no painel',
    untitled: 'Conversa sem título',
    branchLabel: 'Branch:',
    modeLabel: 'Como abrir',
    continue: 'Continuar esta conversa',
    continueDescription:
      'A conversa segue de onde parou, com todo o contexto. Ela não pode estar aberta no terminal ao mesmo tempo.',
    fork: 'Criar uma cópia',
    forkDescription: 'O painel trabalha numa cópia. A conversa original fica como está.',
    makeMain: 'Tornar o agente do projeto',
    recentlyActive:
      'Esta conversa foi alterada há instantes e pode estar aberta em outro lugar. Feche-a lá antes de continuar, ou crie uma cópia.',
    open: 'Abrir no painel',
    importing: 'Importando o histórico…',
    failed: 'Não deu para abrir a conversa.',
  },

  activity: {
    compacting: 'Compactando o contexto…',
    compactingBanner: 'Compactando o contexto. O agente fica parado enquanto isso.',
    requesting: 'Chamando o modelo…',
    thinking: 'Pensando…',
    thinkingTokens: (tokens: string) => `${tokens} tokens`,
    toolSince: (name: string) => `Rodando ${name} há`,
    toolName: (name: string) => `Rodando ${name}`,
    retry: (status: number | null) =>
      `A chamada falhou${status === null ? '' : ` (erro ${status})`}. Tentando de novo em`,
    retryFigures: (seconds: number, attempt: number, maxRetries: number) =>
      `${seconds} s, tentativa ${attempt} de ${maxRetries}`,
    hook: (name: string, event: string) => `Rodando o hook ${name} (${event})…`,
    toolSeconds: (seconds: number) => `${seconds} s`,
  },

  home: {
    title: 'Início',
    attentionTitle: 'Precisa de você',
    attentionEmptyTitle: 'Nada espera você agora',
    requestsTitle: 'Pedidos em andamento',
    requestsEmptyTitle: 'Nenhum pedido ainda',
    requestsEmptyDescription: 'Peça algo a um agente com uma frase e, se quiser, um print.',
    recentRequests: 'Concluídos há pouco',
    requestWithoutText: 'Pedido sem texto',
    openSession: 'Abrir a sessão',
    sessionsTitle: 'Sessões',
    sessionsEmptyTitle: 'Nenhuma sessão ainda',
    sessionsEmptyDescription: 'A primeira sessão de um projeto nasce com o primeiro pedido.',
    mainSession: 'Agente do projeto',
    runningAgents: (count: number) =>
      count === 1 ? '1 subagente rodando' : `${count} subagentes rodando`,
    cost: (formatted: string) => `Custo: ${formatted}`,
    noPreview: 'Sem mensagens ainda',
  },

  attention: {
    permissionKind: 'Pedido de permissão',
    questionKind: 'Pergunta do agente',
    permissionTitles: PERMISSION_TITLES,
    permissionFallbackTitle: 'Usar uma ferramenta',
    questionFallbackTitle: 'O agente tem uma pergunta',
    origin: 'Origem',
    openSession: 'Abrir a sessão',
    commandDetail: 'Comando que vai rodar',
    fileDetail: 'Arquivo que vai mudar',
    inputDetail: 'O que a ferramenta recebe',
    blockedCommandDetail: 'Comando barrado',
    blockedFileDetail: 'Arquivo barrado',
    blockedInputDetail: 'O que a ferramenta ia receber',
    allow: 'Permitir',
    allowAlways: 'Permitir sempre nesta sessão',
    deny: 'Negar',
    denyReason: 'Motivo (opcional)',
    denyReasonHint: 'O agente lê o motivo e pode mudar de caminho.',
    confirmDeny: 'Confirmar que nega',
    backFromDeny: 'Voltar',
    answer: 'Responder',
    skipAnswer: 'Não responder',
    questionCount: (count: number) => `${count} perguntas`,
    answeredOf: (answered: number, total: number) =>
      answered === 1 ? `1 de ${total} respondida` : `${answered} de ${total} respondidas`,
    questionNumber: (position: number, total: number) => `${position} de ${total}`,
    wholeQuestion: 'Ver a pergunta inteira',
    lessOfTheQuestion: 'Ver menos',
    chooseAnOption: 'Escolha uma opção',
    missingAnswers: (count: number) =>
      count === 1 ? 'Falta responder 1 pergunta' : `Falta responder ${count} perguntas`,
    seeRequest: 'Ver o pedido',
    hideRequest: 'Recolher o pedido',
    otherAnswer: 'Outra resposta',
    recommended: 'Recomendada',
    otherAnswerField: 'Sua resposta',
    multiSelectHint: 'Pode marcar mais de uma.',
    reason: 'Motivo do pedido',
    autoDeniedKind: 'Ação barrada',
    autoDeniedTitle: 'O modo automático barrou esta ação',
    autoDeniedAllow: 'Autorizar e tentar de novo',
    autoDeniedKeep: 'Manter barrado',
    sent: 'Resposta enviada.',
    failed: 'A resposta não chegou ao serviço.',
  },

  attachments: {
    attach: 'Anexar imagem',
    fileInput: 'Escolher imagens',
    listLabel: 'Anexos',
    remove: (name: string) => `Remover ${name}`,
    unsupportedType: 'Só dá para anexar imagem PNG, JPEG, WebP ou GIF.',
    tooLarge: (megabytes: number) => `A imagem passa de ${megabytes} MB.`,
    tooMany: (max: number) => `Um pedido leva no máximo ${max} anexos.`,
    unreadable: 'Não deu para ler o arquivo.',
    reading: 'Lendo o anexo…',
    openLarger: (name: string) => `Ver ${name} maior`,
  },

  requestDialog: {
    title: 'Novo pedido',
    description:
      'Escreva o pedido como escreveria no terminal. Cole ou arraste um print, se ajudar.',
    textLabel: 'Pedido',
    textPlaceholder: 'Ex.: termina isso aqui',
    projectLabel: 'Projeto',
    targetLabel: 'Para onde vai',
    targetMain: 'Agente do projeto',
    targetMainDescription: 'A conversa principal do projeto recebe o pedido.',
    targetNew: 'Sessão nova, em paralelo',
    targetNewDescription: 'Uma conversa nova cuida do pedido, sem esperar a principal.',
    send: 'Enviar',
    sending: 'Enviando…',
    noProjectTitle: 'Ainda não há projeto',
    noProjectDescription: 'Um pedido vai para o agente de um projeto. Adicione uma pasta primeiro.',
    failed: 'O pedido não chegou ao serviço.',
  },

  addProject: {
    title: 'Adicionar projeto',
    description: 'Escolha a pasta do repositório. O agente do projeto trabalha dentro dela.',
    breadcrumb: 'Pasta atual',
    root: 'Raiz',
    up: 'Subir um nível',
    foldersLabel: 'Subpastas',
    hasClaudeConfig: 'Tem configuração do Claude Code',
    emptyFolder: 'Esta pasta não tem subpastas.',
    listFailed: 'Não deu para listar esta pasta.',
    nameLabel: 'Nome do projeto (opcional)',
    nameHint: 'Em branco, o projeto leva o nome da pasta.',
    submit: 'Adicionar esta pasta',
    submitting: 'Adicionando…',
    failed: 'Não deu para adicionar o projeto.',
  },

  session: {
    notFoundTitle: 'Sessão não encontrada',
    notFoundDescription: 'Ela pode ter sido apagada, ou o endereço está errado.',
    backHome: 'Voltar para o início',
    loadFailed: 'Não deu para carregar a conversa.',
    loadingConversation: 'Carregando a conversa…',
    conversation: 'Conversa',
    emptyConversation: 'A conversa aparece aqui quando o agente começar.',
    permissionMode: 'Modo de permissão',
    permissionModeInside: 'Modo',
    permissionModeFailed: 'Não deu para trocar o modo.',
    appliesAtNextStep: 'Vale a partir do próximo passo do agente.',
    interrupt: 'Interromper',
    interruptFailed: 'Não deu para interromper.',
    cost: 'Custo acumulado',
    openPanel: 'Abrir o painel da sessão',
    moreOptions: 'Mais opções da sessão',
    optionsTitle: 'Opções da sessão',
    panelTitle: 'Painel da sessão',
    you: 'Você',
    thinking: 'Raciocínio',
    stillThinking: 'Pensando…',
    toolRunning: 'Rodando',
    toolFailed: 'Falhou',
    toolInput: 'Entrada',
    toolOutput: 'Saída',
    toolNoOutput: 'Sem saída.',
    toolDetails: 'Ver detalhes',
    outputTruncated: 'Saída cortada.',
    removedLines: 'Sai',
    addedLines: 'Entra',
    fileContent: 'Conteúdo',
    agentPrompt: 'O que foi pedido',
    actions: (count: number) => (count === 1 ? '1 ação' : `${count} ações`),
    failedActions: (count: number) => (count === 1 ? '1 falhou' : `${count} falharam`),
    agentActivity: 'O que o subagente fez',
    agentNoActivity: 'Nenhum passo do subagente ainda.',
    turnFinished: 'Turno concluído',
    turnInterrupted: 'Interrompido',
    turnFailed: 'O turno terminou com erro',
    noticeCompacted: 'O contexto encheu e foi resumido.',
    noticeFailed: 'A sessão falhou.',
    noticeRateLimited: 'O limite de uso está perto.',
    rateLimitResets: (time: string) => `Renova em ${time}.`,
    noticeModelFallback: (models: string) => `O modelo foi trocado: ${models}`,
    noticeModelRefusal: 'O modelo recusou o pedido.',
    noticeMemoryRecalled: (count: number) =>
      count === 1 ? 'O agente consultou 1 memória' : `O agente consultou ${count} memórias`,
    noticeCompactionFailed: 'Não deu para resumir o contexto.',
    noticeCommandOutput: 'Saída de um comando do Claude Code',
    noticeEngineMessage: 'Aviso do Claude Code',
    noticeHistoryImported: (shown: number, total: number) =>
      shown < total
        ? `Mostrando as últimas ${shown} de ${total} mensagens desta conversa.`
        : 'Mostrando todas as mensagens desta conversa.',
    noticeModeNotApplied: (mode: string) =>
      `O motor não aplicou o modo pedido (${mode}). O seletor mostra o modo em vigor.`,
    noticeHistoryImportedUnknown: 'O histórico desta conversa foi importado.',
    writing: 'O agente está escrevendo',
    openHistory: 'Histórico de conversas',
    views: 'Visão da sessão',
    viewConversation: 'Conversa',
    viewFlow: 'Fluxo',
    flowGraphLabel: 'Fluxo da sessão',
    flowListLabel: 'Passos do fluxo',
    flowEmpty:
      'Esta sessão ainda não tem passos. O fluxo aparece quando o agente chama uma skill, lança um subagente ou monta uma lista de tarefas.',
    openFlow: (summary: string) => `Fluxo: ${summary}`,
    jumpToEnd: 'Ir para o fim',
    pinnedAttention: 'Esperando a sua resposta',
  },

  composer: {
    label: 'Mensagem para o agente',
    placeholder: 'Escreva para o agente. Enter envia, Shift+Enter quebra a linha.',
    shortPlaceholder: 'Escreva para o agente',
    send: 'Enviar',
    priorityLabel: 'Quando entregar',
    priorityNow: 'Mandar agora',
    priorityNext: 'Depois deste passo',
    priorityLater: 'No fim',
    failed: 'A mensagem não chegou ao serviço.',
  },

  panel: {
    tabs: 'Painel da sessão',
    steps: 'Passos',
    agents: 'Agentes',
    deliverables: 'Entregáveis',
    details: 'Detalhes',
  },

  timings: {
    usual: (duration: string) => `costuma levar ${duration}`,
    endsAt: (clock: string) => `previsto para ${clock}`,
    over: (duration: string) => `passou do costume (${duration})`,
    unmeasured: 'sem tempo medido ainda',
    agent: (clock: string) => `Previsão do agente: ${clock}`,
    agentOver: (clock: string) => `passou da previsão do agente (${clock})`,
    stage: (clock: string) => `Previsão desta etapa: ${clock}`,
    stageOver: 'Previsão desta etapa: passou do previsto',
    measuredOf: (measured: number, total: number) => `(${measured} de ${total} com tempo medido)`,
    title: 'Tempos medidos nesta máquina',
    range: (shortest: string, longest: string) => `de ${shortest} a ${longest}`,
    runs: (count: number) => plural(count, 'rodada', 'rodadas'),
  },

  steps: {
    emptyTitle: 'Nenhum passo ainda',
    emptyDescription: 'Os passos aparecem quando o agente planeja o trabalho em lista.',
    pending: 'Pendente',
    inProgress: 'Em andamento',
    completed: 'Concluído',
    ready: 'Pode começar',
    waitsFor: (subject: string) => `Espera ${subject}`,
  },

  agents: {
    seeReport: 'Ver o relatório',
    copyReport: 'Copiar',
    copyOutcomes: {
      copied: 'Relatório copiado.',
      failed: 'Não deu para copiar. Selecione o texto e copie.',
    },
    reportOf: (agent: string) => `Relatório de ${agent}`,
    agentType: 'Tipo',
    emptyTitle: 'Nenhum subagente ainda',
    emptyDescription: 'Os agentes que a sessão disparar aparecem aqui, em árvore.',
    tokens: 'Tokens',
    toolUses: 'Ferramentas usadas',
    lastTool: 'Última ferramenta',
    duration: 'Duração',
    background: 'Em segundo plano',
  },

  deliverables: {
    emptyTitle: 'Nenhum entregável ainda',
    emptyDescription: 'O que o agente fez para você abrir aparece aqui: página, revisão, arquivo.',
    kinds: {
      page: 'Página',
      review: 'Revisão',
      document: 'Documento',
      file: 'Arquivo',
    },
    updatedKinds: {
      page: 'Página atualizada',
      review: 'Revisão atualizada',
      document: 'Documento atualizado',
      file: 'Arquivo atualizado',
    },
    cardName: (title: string) => `Entregável: ${title}`,
    open: (title: string) => `Abrir ${title}`,
    updatedAt: (clock: string) => `atualizado às ${clock}`,
    bySubagent: 'entregue por um subagente',
    opensInNewTab: 'Abre em outra aba',
    unsafeLink: 'Endereço fora do padrão. Copie com cuidado.',
  },

  details: {
    emptyTitle: 'Sem detalhes ainda',
    emptyDescription: 'Os detalhes chegam quando o Claude Code inicia a sessão.',
    claudeCodeVersion: 'Versão do Claude Code',
    authentication: 'Autenticação',
    authenticationLabels: AUTHENTICATION_LABELS,
    model: 'Modelo',
    effort: 'Esforço',
    noEffortLevel: 'O modelo não usa nível de esforço',
    cwd: 'Pasta de trabalho',
    skills: 'Skills',
    slashCommands: 'Comandos',
    agents: 'Agentes',
    mcpServers: 'Servidores MCP',
    none: 'Nenhum',
    instructions: 'Instruções carregadas',
    instructionsHelp: 'São as mesmas instruções que o Claude Code lê no terminal.',
    instructionsEmpty: 'Nenhuma instrução carregada ainda.',
    instructionScopes: INSTRUCTION_SCOPE_LABELS,
    agentTypes: 'Tipos de agente do projeto',
    agentTypesHelp:
      'O modelo e o esforço de cada tipo de agente vêm do arquivo dele em .claude/agents.',
    agentTypeInherits: 'herda do agente principal',
  },

  fleet: {
    title: 'Todos os projetos',
    agents: (running: number, limit: number | null) =>
      limit === null
        ? plural(running, 'agente rodando', 'agentes rodando')
        : `${running} de ${plural(limit, 'agente rodando', 'agentes rodando')}`,
    weekCost: (cost: string) => `${cost} nesta semana`,
    weekCostHint: 'O que os turnos custaram desde segunda-feira.',
    projectAgents: (count: number) => plural(count, 'agente', 'agentes'),
    working: (count: number) => `${count} trabalhando`,
    waiting: (count: number) => (count === 1 ? '1 espera você' : `${count} esperam você`),
    failed: (count: number) => (count === 1 ? '1 falhou' : `${count} falharam`),
    queued: (count: number) => `${count} na fila`,
    stopped: (count: number) => plural(count, 'parada', 'paradas'),
    inTerminal: (count: number) => `${count} no terminal`,
    nothingRuns: 'Nada rodando',
    stoppedRow: 'Parou no meio do trabalho',
    resume: 'Retomar',
    resumeOf: (title: string) => `Retomar ${title}`,
    resuming: 'Retomando…',
    resumeFailed: 'Não deu para retomar a sessão.',
    stoppedNotice: 'Esta sessão parou no meio do trabalho. A conversa está inteira.',
    failedNotice: 'Esta sessão parou com erro. A conversa está inteira.',
    machineTitle: 'Agora na máquina',
    heavyListLabel: 'Trabalho pesado',
    lineListLabel: 'Pedidos na fila',
    heavyRunning: 'Rodando',
    heavyWaiting: 'Na fila',
    heavyUses: (resources: string[]) => `usa ${resources.map(resourceName).join(', ')}`,
    heavyWaitsFor: (holders: string) => `espera ${holders}`,
    heavyHolder: (label: string, project: string) => `${label} (${project})`,
    heavyWaitsItsTurn: 'espera a vez',
    heldInThisSession: (label: string) => `${label} espera a vez na máquina.`,
    heldBy: (holders: string) => `Quem segura agora: ${holders}. O comando começa sozinho.`,
    heldNobody: 'O comando começa sozinho.',
    inLineTitle: 'Na fila da máquina',
    inLine: (running: number, limit: number | null) =>
      limit === null
        ? 'O pedido começa sozinho.'
        : `${running} de ${plural(limit, 'agente rodando', 'agentes rodando')}. O pedido começa sozinho quando abrir vaga.`,
    leaveLine: 'Tirar da fila',
    leaveLineOf: (text: string) => `Tirar da fila: ${text}`,
    leaveLineFailed: 'Não deu para tirar o pedido da fila.',
    limitTitle: 'Agentes ao mesmo tempo',
    limitLabel: 'Agentes ao mesmo tempo, somando todos os projetos',
    limitNone: 'sem limite',
    limitOf: (count: number) => plural(count, 'agente', 'agentes'),
    limitNote:
      'Com o limite cheio, um pedido novo espera na fila e começa sozinho quando abrir vaga. O painel nunca para um agente por causa do limite. Uma sessão que espera você não ocupa vaga.',
    heavyProblem: (project: string) =>
      `${project}: o arquivo .claude/crowd-control.json não pôde ser lido. A fila de trabalho pesado não vale para este projeto.`,
  },

  terminals: {
    group: 'No terminal',
    states: {
      working: 'Trabalhando',
      waiting: 'Espera você',
      idle: 'Pronta',
      failed: 'Falhou',
      unknown: 'Sem notícia',
    },
    untitled: 'Sessão do terminal',
    readOnly: 'Só leitura',
    badge: 'terminal',
    lastActivity: (when: string) => `última atividade ${when}`,
    agents: (count: number) => plural(count, 'subagente rodando', 'subagentes rodando'),
    waitKinds: {
      question: 'Pergunta no terminal',
      permission: 'Permissão no terminal',
      other: 'Espera no terminal',
    },
    answerThere: 'Responda no terminal',
    options: 'Opções',
    seeConversation: 'Ver a conversa',
    directory: 'Pasta',
    readOnlyNote:
      'Esta sessão roda no seu terminal. O painel só acompanha: para responder ou pedir algo, use o terminal.',
    loading: 'Lendo a conversa…',
    loadFailed: 'Não deu para ler a conversa.',
    closedTitle: 'Esta sessão não está mais aberta no terminal',
    closedDescription: 'Para continuar de onde ela parou, abra as conversas do projeto.',
    openHistory: 'Ver as conversas do projeto',
    more: (count: number) => `mais ${count} no terminal`,
  },

  observation: {
    title: 'Sessões do terminal',
    open: 'Sessões do terminal…',
    intro:
      'O Claude Code do terminal pode avisar o painel do que acontece: sessão que começa, espera você ou termina. A sessão aparece aqui, só para leitura.',
    states: {
      not_installed: 'Desligada',
      installed: 'Ligada',
      outdated: 'Desatualizada',
      unreadable: 'Arquivo não lido',
    },
    loading: 'Lendo a configuração…',
    loadFailed: 'Não deu para ler a configuração do Claude Code.',
    whatTitle: 'O que será gravado',
    writtenTitle: 'O que está gravado',
    whatWhere: 'Arquivo',
    newFile: 'Ele ainda não existe e será criado.',
    keepsYours: (count: number) =>
      count === 0
        ? 'Nada do que já está no arquivo muda.'
        : count === 1
          ? 'O hook que você já tem fica como está.'
          : `Os ${count} hooks que você já tem ficam como estão.`,
    addsTitle: 'Texto que entra no arquivo',
    secretTitle: 'Segredo do painel',
    secretNote:
      'Fica fora do arquivo acima, num arquivo que só você lê. Ele só serve para avisar o painel.',
    backupTitle: 'Cópia de segurança',
    backupNote: 'Antes de gravar, o painel guarda o arquivo como está nesta pasta.',
    limitsTitle: 'O que o painel faz com os avisos',
    limits: [
      'Só guarda sessões das pastas dos seus projetos. O resto é descartado.',
      'Guarda o título, o estado e a pergunta que espera você. Senha e token são mascarados.',
      'Um aviso nunca inicia agente, aprova permissão ou responde pergunta.',
      'Com o painel fechado, o terminal segue igual: o aviso se perde e nada aparece.',
    ],
    install: 'Gravar os hooks',
    update: 'Gravar a versão nova',
    installing: 'Gravando…',
    installNote: 'O painel grava só depois deste clique. Dá para desfazer.',
    installed: 'Gravado. Sessões novas do terminal já aparecem no painel.',
    undone: 'Desfeito. O arquivo não tem mais nada do painel.',
    uninstall: 'Desfazer',
    uninstalling: 'Desfazendo…',
    uninstallNote: 'Tira só os hooks do painel. O que você mudou depois no arquivo fica como está.',
    lastEvent: (when: string) => `Último aviso recebido ${when}.`,
    noEvent: 'Nenhum aviso recebido ainda. Abra uma sessão nova no terminal.',
    lastBackup: (path: string) => `Última cópia: ${path}`,
    changeFailed: 'Nada foi gravado.',
    reload: 'Ler de novo',
    unreadable:
      'O arquivo não está no formato esperado. O painel não mexe nele. Conserte o arquivo e leia de novo.',
    hooksDisabled:
      'Este arquivo desliga todos os hooks (disableAllHooks). Os avisos só chegam se você ligar de novo.',
    rewritesLayout:
      'A formatação do arquivo muda: espaços e quebras de linha. O conteúdo fica igual, e o desfazer devolve o original.',
    tooOld: (version: string, oldest: string) =>
      `O seu Claude Code é o ${version}. Estes hooks pedem o ${oldest} ou mais novo.`,
    unknownVersion:
      'Não achei o Claude Code para conferir a versão. Confirme que ele está atualizado antes de gravar.',
    outdated: 'Os hooks gravados são de outra versão do painel.',
  },

  worktrees: {
    menu: 'Worktrees',
    menuDescription: 'As pastas de trabalho deste repositório.',
    title: (project: string) => `Worktrees de ${project}`,
    loading: 'Lendo as worktrees…',
    listLabel: 'Worktrees do projeto',
    unavailable: 'Esta pasta não é um repositório git.',
    loadFailed: 'Não deu para ler as worktrees.',
    refresh: 'Atualizar',
    main: 'principal',
    locked: 'travada',
    detached: 'sem branch',
    states: {
      clean: 'Limpa',
      changed: 'Com alteração',
      missing: 'A pasta sumiu',
      unknown: 'Não consegui ler',
    },
    changedFiles: (count: number) => plural(count, 'arquivo sem commit', 'arquivos sem commit'),
    lastCommit: (when: string) => `último commit ${when}`,
    created: (when: string) => `criada ${when}`,
    sessions: (count: number) => plural(count, 'sessão aqui', 'sessões aqui'),
    openSession: 'Abrir sessão nesta worktree',
    openSessionOf: (name: string) => `Abrir sessão nesta worktree, ${name}`,
    opening: 'Abrindo…',
    openFailed: 'Não deu para abrir a sessão.',
    planOpen: 'Ver o que dá para limpar',
    planning: 'Conferindo…',
    planFailed: 'Não deu para conferir o que limpar.',
    planTitle: 'O que dá para limpar',
    planNothing: 'Nada para limpar agora.',
    planGoes: 'Saem',
    planGone: 'Saíram',
    planStays: 'Ficam',
    planActions: {
      remove: 'pasta removida',
      prune: 'só o registro sai: a pasta já não existe',
      keep: 'fica',
    },
    apply: (count: number) => (count === 1 ? 'Limpar 1 worktree…' : `Limpar ${count} worktrees…`),
    confirmTitle: 'Limpar worktrees',
    confirmQuestion: (count: number) =>
      count === 1
        ? 'Esta worktree sai da sua máquina:'
        : `Estas ${count} worktrees saem da sua máquina:`,
    confirmKept:
      'O último commit de cada uma fica guardado em refs/backup, e os arquivos ignorados da .claude vão para .claude/archive. A branch continua no repositório.',
    confirm: 'Limpar',
    applying: 'Limpando…',
    cancel: 'Cancelar',
    applyFailed: 'A limpeza não aconteceu.',
    applied: (count: number) => plural(count, 'worktree limpa', 'worktrees limpas'),
    backupAt: (reference: string) => `commit guardado em ${reference}`,
    archivedAt: (path: string) => `arquivos guardados em ${path}`,
  },

  markdown: {
    imageLink: (alt: string) => (alt ? `Imagem: ${alt}` : 'Imagem'),
  },

  help: {
    button: 'Ajuda e guias',
    heading: 'O que você quer fazer?',
    completed: 'Feito',
    shortcuts: 'Atalhos de teclado',
    shortcutsDescription: 'O que dá para fazer sem tirar a mão do teclado.',
    reviewFirstSteps: 'Rever os primeiros passos',
    shortcutList: [
      { keys: ['⌘/Ctrl', 'K'], action: 'Abrir o novo pedido, de qualquer tela' },
      { keys: ['⌘/Ctrl', 'Enter'], action: 'Enviar o pedido que está no diálogo' },
      { keys: ['Enter'], action: 'Enviar a mensagem na conversa' },
      { keys: ['Shift', 'Enter'], action: 'Quebrar a linha na mensagem' },
      { keys: ['Esc'], action: 'Fechar um diálogo ou sair de um guia' },
    ],
  },

  guide: {
    progress: (current: number, total: number) => `Passo ${current} de ${total}`,
    back: 'Voltar',
    next: 'Próximo',
    finish: 'Concluir',
    skip: 'Pular',
    exit: 'Sair do guia',
    start: 'Começar este guia',
    firstRunTitle: 'Primeiros passos',
    firstRunBody:
      'Um guia curto leva você pela tela: adicionar um projeto e fazer o primeiro pedido. Você faz cada passo, o guia só aponta.',
    firstRunStart: 'Começar o guia',
    firstRunDismiss: 'Agora não',
  },

  guides: {
    firstSteps: {
      summary: summary('Primeiros passos', 'Adicionar um projeto e fazer o primeiro pedido.'),
      openProjectDialog: step(
        'Comece por um projeto',
        'Um projeto é a pasta de um repositório. Clique em "Adicionar projeto".',
      ),
      chooseFolder: step(
        'Ache a pasta do repositório',
        'Entre nas pastas até chegar à do projeto. As que já têm configuração do Claude Code vêm marcadas.',
      ),
      confirmFolder: step(
        'Confirme a pasta',
        'Com a pasta certa aberta, clique em "Adicionar esta pasta".',
      ),
      openRequestDialog: step(
        'Agora, o primeiro pedido',
        'Clique em "Novo pedido". O atalho ⌘/Ctrl+K abre de qualquer tela.',
      ),
      writeRequest: step(
        'Escreva o que você quer',
        'Uma frase basta, do jeito que você escreveria no terminal.',
      ),
      sendRequest: step('Envie', 'Clique em "Enviar". O agente do projeto recebe o pedido.'),
      done: step(
        'Pronto. É aqui que você acompanha',
        'A conversa mostra o que o agente faz. Quando ele precisar de você, a pendência aparece aqui e no início.',
      ),
    },
    askAnAgent: {
      summary: summary('Pedir algo a um agente', 'Uma frase, com ou sem print, para um projeto.'),
      openDialog: step(
        'Abra o novo pedido',
        'Clique em "Novo pedido". O atalho ⌘/Ctrl+K abre de qualquer tela.',
      ),
      write: step(
        'Escreva a instrução',
        'A frase é a instrução. Escreva como escreveria no terminal. Comece com "/" para escolher uma skill do projeto.',
      ),
      attach: step(
        'Anexe um print, se ajudar',
        'Cole com ⌘/Ctrl+V, arraste a imagem para o diálogo ou use este botão. O print mostra o que é "isso". Ele não autoriza nada.',
      ),
      destination: step(
        'Escolha o projeto e o destino',
        'O agente do projeto é o padrão. Uma sessão nova serve quando ele está ocupado e o pedido não pode esperar.',
      ),
      send: step('Envie o pedido', 'Clique em "Enviar", ou use ⌘/Ctrl+Enter.'),
      follow: step(
        'Acompanhe por aqui',
        'A conversa mostra cada passo do agente. Os passos, os agentes e os entregáveis ficam no painel da sessão.',
      ),
    },
    answerAnAgent: {
      summary: summary('Responder a um agente', 'Permissões e perguntas que esperam você.'),
      nothingWaiting: step(
        'Nada espera você agora',
        'Quando um agente pedir permissão ou fizer uma pergunta, o cartão aparece nesta seção, e o contador do topo avisa.',
      ),
      section: step(
        'Tudo que espera você fica aqui',
        'Cada cartão é uma parada de um agente. Ele só continua depois da sua resposta.',
      ),
      card: step(
        'Responda no próprio cartão',
        'Um pedido de permissão mostra o comando ou o arquivo exato: permita ou negue. Uma pergunta traz opções: escolha e clique em "Responder".',
      ),
    },
    followTheWork: {
      summary: summary('Acompanhar o trabalho', 'A conversa, os passos, os agentes e as entregas.'),
      noSession: step(
        'Ainda não há sessão',
        'Uma sessão nasce com o primeiro pedido a um projeto. Faça um pedido e volte a este guia.',
      ),
      conversation: step(
        'A conversa',
        'Aqui aparece o que o agente escreve e cada ferramenta que ele usa. Clique numa linha para ver o detalhe.',
      ),
      steps: step(
        'Os passos',
        'Quando o agente planeja em lista, os passos aparecem aqui: o que já foi feito, o que roda e o que espera.',
      ),
      agents: step(
        'Os agentes',
        'Clique em "Agentes". Cada agente mostra nome, modelo e esforço. A marca "complexa" ou "simples" diz o nível que o agente do projeto escolheu para aquele subagente.',
      ),
      deliverables: step(
        'Os entregáveis',
        'Clique em "Entregáveis". Revisão aberta e página publicada ficam aqui, com o link.',
      ),
    },
    interruptAndContinue: {
      summary: summary('Interromper e continuar', 'Parar um agente e dizer o que vem depois.'),
      interrupt: step(
        'Interromper',
        'Enquanto o agente trabalha, o botão "Interromper" aparece aqui. Ele para o turno, e a conversa fica onde estava.',
      ),
      composer: step(
        'Dizer o que vem depois',
        'Escreva aqui para continuar. Com o agente trabalhando, você escolhe: mandar agora, depois deste passo ou no fim.',
      ),
    },
    addAProject: {
      summary: summary('Adicionar um projeto', 'Registrar a pasta de um repositório.'),
      browse: step(
        'Navegue pelas pastas',
        'Clique numa pasta para entrar. A marca "Tem configuração do Claude Code" mostra onde já há um projeto preparado.',
      ),
      name: step('Dê um nome, se quiser', 'Em branco, o projeto leva o nome da pasta.'),
    },
    permissionMode: {
      summary: summary('Trocar o modo de permissão', 'Quanto o agente pergunta antes de agir.'),
      tip: step(
        'O modo de permissão',
        'Escolha aqui se o agente pergunta antes de agir, aceita edições, só planeja ou decide sozinho. Vale para esta sessão.',
      ),
    },
    sessionFlow: {
      summary: summary('Ver o fluxo de uma sessão', 'Skills, passos e subagentes num desenho.'),
      openTab: step(
        'Abra o fluxo',
        'Clique em "Fluxo". A conversa continua ao lado, em "Conversa".',
      ),
      read: step(
        'Cada caixa é um passo',
        'Uma caixa é uma skill chamada, um passo da lista do agente ou um subagente. A cor diz o estado, e o âmbar é o que espera você.',
      ),
      pick: step(
        'Clique numa caixa',
        'Um subagente abre na aba "Agentes". Uma skill ou um passo leva ao trecho da conversa. Em tela estreita o fluxo aparece em lista.',
      ),
    },
    followALoop: {
      summary: summary('Acompanhar um loop', 'Os itens de um épico, por frente e dependência.'),
      openMenu: step(
        'Abra as opções do projeto',
        'Clique nos três pontos ao lado do projeto e escolha "Loops".',
      ),
      list: step(
        'Escolha o loop',
        'Cada linha traz o estado, o modo e a contagem de itens. Os pausados esperam você e vêm primeiro. Clique num loop.',
      ),
      graph: step(
        'Leia o grafo',
        'Cada faixa é uma frente. As setas são dependências. Clique num item para ver do que ele depende e por que está bloqueado.',
      ),
    },
    entryGuide: {
      summary: summary(
        'Guia de entrada',
        'Para quem chega no time: a máquina, as regras do projeto e o primeiro pedido.',
      ),
      welcome: step(
        'Bem-vindo ao painel',
        'O painel conduz o Claude Code pela tela, com as skills e as regras de cada projeto. Este guia passa pelo que você precisa no primeiro dia: a sua máquina, as regras do projeto, a conta do Claude e onde pedir e responder.',
      ),
      desktopApp: step(
        'O aplicativo, sem assinatura da Apple',
        'Se você recebeu o aplicativo de outra pessoa, o macOS recusa a primeira abertura. Abra Ajustes do Sistema, Privacidade e Segurança, e clique em "Abrir mesmo assim". Um aplicativo gerado na sua máquina abre direto. Para atualizar, instale a imagem nova por cima: os seus dados ficam na sua pasta de usuário.',
      ),
      noProject: step(
        'Primeiro, a pasta do projeto',
        'O resto do guia acontece dentro de um projeto. Adicione a pasta do repositório que você clonou e volte aqui.',
      ),
      openSetup: step(
        'Abra a configuração do projeto',
        'Clique nos três pontos ao lado do projeto e escolha "Configuração".',
      ),
      check: step(
        'O que falta na sua máquina',
        'A skill de setup do projeto confere as ferramentas, as chaves e quem é você. Cada passo diz o que falta, e o conserto abre no terminal da própria página.',
      ),
      policy: step(
        'O que o projeto não deixa fazer',
        'O modo em que todo agente começa e o que ele nunca faz neste projeto. Vale para todo mundo do time, e o painel não afrouxa.',
      ),
      adapter: step(
        'Onde as skills acham as coisas',
        'O adaptador diz onde moram o board, as revisões e as horas. Ele já vem no repositório. Se faltar, crie por aqui.',
      ),
      accounts: step(
        'A sua conta do Claude',
        'O login é feito no Claude Code, no terminal, e fica lá. O painel nunca guarda senha. Aqui você vê a conta em uso e quanto do limite dela já foi. Um clique abre as contas.',
      ),
      ask: step(
        'Peça a um agente',
        'Uma frase, com um print se ajudar, para o agente do projeto. O guia "Pedir a um agente" mostra cada parte.',
      ),
      waits: step(
        'O que espera você',
        'Perguntas dos agentes, pedidos de permissão, revisões e loops parados caem aqui. Nada sai da máquina sem o seu sim.',
      ),
      help: step(
        'Os outros guias',
        'Cada tarefa do dia a dia tem um guia aqui: tarefas, loops, contas, modo de permissão.',
      ),
    },
    myTasks: {
      summary: summary('Ver minhas tarefas', 'Cards do board e revisões abertas, por projeto.'),
      open: step('Abra as tarefas', 'Clique em "Tarefas".'),
      collect: step(
        'Colete os cards',
        'O botão "Atualizar tarefas" roda a skill de fila do projeto. Pode levar alguns segundos.',
      ),
      present: step(
        'Quadro ou lista',
        'Escolha como ver. O botão de cada card abre um pedido já escrito. O título abre o card inteiro.',
      ),
      move: step(
        'Mova um card',
        'Arraste o card para outra coluna, ou use "Mover para…" no menu dele. O painel só escreve no board depois do seu sim.',
      ),
      measure: step(
        'Entregas em voo',
        'Este botão mede em que estágio está cada entrega e o que falta nela.',
      ),
    },
    whatWaits: {
      summary: summary(
        'Ver o que espera você',
        'Pedidos dos agentes, revisões, cards e loops, numa lista só.',
      ),
      header: step(
        'O contador',
        'Este botão conta tudo que pede uma ação sua. Ele fica âmbar quando um agente pergunta ou pede permissão.',
      ),
      list: step(
        'A lista',
        'Primeiro vem o que os agentes pedem. Depois, por projeto, o que as revisões, os cards e os loops pedem. "Conferir as fontes agora" lê tudo de novo.',
      ),
      ask: step(
        'Passe o item a um agente',
        'O botão "Pedir a um agente" abre um pedido com o item já escrito. Você lê e envia: o painel nunca envia sozinho.',
      ),
    },
    severalAccounts: {
      summary: summary(
        'Usar mais de uma conta do Claude',
        'A ordem das contas e a troca quando uma chega perto do limite.',
      ),
      openSettings: step('Abra as configurações', 'Clique na engrenagem.'),
      openAccounts: step('Abra as contas', 'Clique em "Contas do Claude".'),
      order: step(
        'A ordem de uso',
        'A primeira conta trabalha enquanto tem folga. Cada linha mostra quem entrou, a folga e os limites lidos. As setas mudam a ordem.',
      ),
      add: step(
        'Outra conta',
        'Dê um nome e clique em "Adicionar conta". O painel mostra o comando do terminal para entrar nela. Ele nunca vê a senha.',
      ),
      switching: step(
        'A troca automática',
        'Com "Trocar de conta sozinho" ligado, o painel passa as sessões para a conta seguinte perto do limite. Desligar deixa a troca com você.',
      ),
    },
    resumeConversation: {
      summary: summary(
        'Retomar uma conversa antiga',
        'Seguir no painel uma conversa do Claude Code.',
      ),
      noProject: step(
        'Ainda não há projeto',
        'As conversas são de um projeto. Adicione a pasta do repositório e volte a este guia.',
      ),
      openMenu: step(
        'Abra as opções do projeto',
        'Clique nos três pontos ao lado do projeto e escolha "Conversas".',
      ),
      choose: step(
        'Escolha a conversa',
        'A lista traz as conversas do Claude Code feitas nesta pasta, da mais recente para a mais antiga. A busca filtra pelo título e pela primeira mensagem.',
      ),
      mode: step(
        'Continuar ou copiar',
        'Continuar segue a mesma conversa. Criar uma cópia deixa a original como está: é o caminho seguro quando ela pode estar aberta no terminal.',
      ),
      open: step(
        'Abra no painel',
        'Clique em "Abrir no painel". O painel importa o histórico recente e mostra a conversa como uma sessão.',
      ),
    },
    automaticMode: {
      summary: summary(
        'Deixar os agentes no automático',
        'O agente segue sozinho e só para no que for barrado.',
      ),
      openSettings: step('Abra as configurações', 'Clique na engrenagem, no topo da tela.'),
      chooseMode: step(
        'Escolha o modo automático',
        'Em "Modo padrão dos agentes", escolha "Automático". Vale para as sessões novas e troca o modo das que já existem.',
      ),
      blocked: step(
        'O que for barrado chega aqui',
        'No automático, um classificador confere cada ação. O que ele barrar aparece nesta seção, e você decide: autorizar e tentar de novo, ou manter barrado.',
      ),
    },
    theme: {
      summary: summary('Trocar o tema', 'Escuro ou claro.'),
      tip: step(
        'O tema',
        'Este botão alterna entre o tema escuro e o claro. A escolha fica guardada.',
      ),
    },
  },
  planning: {
    title: 'Planejamento',
    nav: 'Planejamento',
    noProjects: 'Adicione um projeto para planejar os próximos dias.',
    loading: 'Lendo o plano…',
    loadFailed: 'Não deu para ler o plano.',
    sync: 'Atualizar fontes',
    syncing: 'Lendo as fontes… pode levar alguns minutos.',
    syncFailed: 'Não deu para ler as fontes.',
    changeFailed: 'Não deu para mudar o plano.',
    sources: 'Fontes',
    sourceOk: (source: string) => `${source} lido`,
    sourceNeverRead: (source: string) => `${source} ainda não lido`,
    sourceFailed: (source: string) => `${source} falhou`,
    sourceNotConfigured: (source: string) => `${source} não configurado`,
    readAt: (when: string) => `lido ${when}`,
    today: 'Hoje',
    tomorrow: 'Amanhã',
    day: (name: string, date: string) => `${name}, ${date}`,
    overdue: 'Atrasados',
    overdueHint: 'Planejados para um dia que passou e ainda abertos.',
    later: 'Mais adiante',
    unplanned: 'A planejar',
    unplannedEmpty: 'Tudo o que está aberto já tem dia.',
    noItems: 'Nenhum item nas fontes. Atualize as fontes para ler de novo.',
    dayEmpty: 'Nada planejado para este dia.',
    remaining: (duration: string) => `${duration} restantes`,
    unestimated: (count: number) => `${count} sem estimativa`,
    estimateLabel: (reference: string) => `Estimativa de ${reference}, em horas`,
    measuredEstimate: (duration: string) => `estimativa medida: ${duration}`,
    worked: (duration: string) => `${duration} trabalhadas`,
    moveTo: 'Mover para…',
    planFor: 'Planejar para…',
    unplan: 'Tirar do plano',
    moveUp: (reference: string) => `Subir ${reference}`,
    moveDown: (reference: string) => `Descer ${reference}`,
    menu: (reference: string) => `Opções de ${reference}`,
    gone: 'Fora da última leitura',
    goneHint: 'O item saiu da fonte, ou mudou de lugar nela. Ele fica no plano até você tirá-lo.',
    logHours: 'Lançar horas',
    kinds: {
      task: 'Tarefa',
      epic: 'Épico',
      review: 'Revisão',
      mention: 'Menção',
      pipeline: 'Pipeline',
    },
    summary: 'Resumo para a reunião',
  },

  meeting: {
    title: 'Resumo para a reunião',
    description: 'Do último dia útil até agora, com o registro do painel e as pendências.',
    loading: 'Montando o resumo…',
    failed: 'Não deu para montar o resumo.',
    copy: 'Copiar o resumo',
    copied: 'Resumo copiado.',
    copyFailed: 'Não deu para copiar. Selecione o texto e copie à mão.',
    heading: (date: string) => `Resumo desde ${date}`,
    moved: 'O que andou',
    waiting: 'O que espera, e quem',
    blockers: 'O que trava',
    running: 'Rodando agora',
    nothing: 'Nada.',
    cardMoved: (project: string, card: string, title: string, from: string, to: string) =>
      `${project}: ${card} (${title}) foi de "${from}" para "${to}".`,
    cardStopped: (project: string, card: string, title: string, from: string, to: string) =>
      `${project}: ${card} (${title}) saiu de "${from}" para "${to}" e parou no meio do caminho.`,
    requestFinished: (project: string, title: string) => `${project}: pedido concluído — ${title}.`,
    loopFinished: (project: string, title: string, done: number) =>
      `${project}: o loop "${title}" foi concluído, com ${plural(done, 'item feito', 'itens feitos')}.`,
    hoursLogged: (project: string, card: string, hours: string) =>
      `${project}: ${hours} h lançadas em ${card}.`,
    waitsForYou: {
      question: (project: string, where: string) =>
        `${project}: um agente fez uma pergunta em "${where}" e espera você.`,
      permission: (project: string, where: string) =>
        `${project}: um agente pede permissão em "${where}" e espera você.`,
      review_requested: (project: string, reference: string, title: string) =>
        `${project}: a revisão ${reference} (${title}) espera a sua revisão.`,
      open_threads: (project: string, reference: string, title: string) =>
        `${project}: a revisão ${reference} (${title}) tem threads abertas para você responder.`,
      changes_requested: (project: string, reference: string, title: string) =>
        `${project}: a revisão ${reference} (${title}) pede mudanças a você.`,
      ready_to_merge: (project: string, reference: string, title: string) =>
        `${project}: a revisão ${reference} (${title}) está aprovada e espera você mesclar.`,
      card_rejected: (project: string, reference: string, title: string) =>
        `${project}: o card ${reference} (${title}) voltou e espera você.`,
      card_to_move: (project: string, reference: string, title: string) =>
        `${project}: o card ${reference} (${title}) está atrás do código e espera você movê-lo.`,
      loop_paused: (project: string, reference: string) =>
        `${project}: o loop ${reference} está pausado com uma pergunta para você.`,
      other: (project: string, reference: string, title: string) =>
        `${project}: ${reference} (${title}) espera você.`,
    },
    waitsForOthers: (project: string, reference: string, title: string) =>
      `${project}: a revisão ${reference} (${title}) espera a revisão de outra pessoa.`,
    blocked: {
      pipeline_failed: (project: string, reference: string) =>
        `${project}: o pipeline da revisão ${reference} falhou.`,
      conflicts: (project: string, reference: string) =>
        `${project}: a revisão ${reference} tem conflito com a base.`,
      source_failed: (project: string, reference: string) =>
        `${project}: a fonte ${reference} falhou na última leitura.`,
      session_failed: (project: string, reference: string) =>
        `${project}: a sessão "${reference}" falhou.`,
    },
    runningNow: (project: string, title: string) => `${project}: um agente trabalha em "${title}".`,
  },

  hours: {
    title: (card: string) => `Lançar horas em ${card}`,
    description:
      'O lançamento sai no seu nome, no controle de horas do projeto. Nada é enviado antes da sua confirmação.',
    loading: 'Procurando o card de horas…',
    loadFailed: 'Não deu para achar o card de horas.',
    unavailable: 'Este projeto não tem a skill de horas.',
    cardLabel: 'Card de horas',
    suggested: (name: string) => `${name} (o da entrega)`,
    noCards: 'A skill não achou um card de horas para este card.',
    searchProblem: 'A busca de cards de horas falhou. Vale o card da entrega.',
    hoursLabel: 'Horas',
    measured: (duration: string) => `Medido nas sessões que citam o card: ${duration}.`,
    measuredSince: (duration: string) =>
      `Medido nas sessões que citam o card, desde o último lançamento: ${duration}.`,
    useMeasured: (hours: string) => `Usar ${hours} h`,
    descriptionLabel: 'O que foi feito',
    descriptionHint: 'Uma ou duas frases, na primeira pessoa, sem nome de ninguém.',
    startLabel: 'Início (opcional)',
    startHint: 'Sem início, o lançamento termina agora.',
    check: 'Conferir',
    checking: 'Conferindo com a skill…',
    checkFailed: 'A skill não aceitou o lançamento.',
    alreadyLogged: 'Já lançado neste card',
    nothingLogged: 'Nada lançado ainda neste card.',
    entry: (hours: string, description: string) => `${hours} h — ${description}`,
    confirm: (hours: string, card: string) => `Lançar ${hours} h no card ${card}?`,
    confirmStart: (start: string) => `Início: ${start}.`,
    confirmEndsNow: 'O lançamento termina agora.',
    confirmWarning: 'A entrada sai no seu nome. Apagar depois deixa rastro.',
    post: (hours: string) => `Lançar ${hours} h`,
    posting: 'Lançando…',
    back: 'Voltar e editar',
    logged: (hours: string, card: string) => `${hours} h lançadas no card ${card}.`,
    notConfirmed:
      'A skill enviou, mas não achou o lançamento ao reler. Confira no controle de horas antes de lançar de novo.',
    failed: 'Não deu para lançar.',
    deleteAction: 'Apagar',
    deleteEntry: (time: string, hours: string) => `Apagar o lançamento de ${time} (${hours} h)`,
    deleteUndatedEntry: (hours: string) => `Apagar o lançamento de ${hours} h`,
    deleteChecking: 'Conferindo…',
    deleteTitle: 'Apagar o lançamento',
    deleteDescription:
      'O lançamento sai do controle de horas e não volta. A exclusão fica registrada no card, no seu nome.',
    deleteConfirm: 'Apagar',
    deleting: 'Apagando…',
    deleteCancel: 'Cancelar',
    deleteNotConfirmed:
      'A skill pediu para apagar, mas o lançamento continua no card. Confira no controle de horas antes de tentar de novo.',
    deleteFailed: 'Não deu para apagar.',
  },

  triage: {
    find: 'Descobrir o destino',
    finding: 'Lendo o pedido…',
    hint: 'Um agente que só lê compara o pedido com os projetos e sugere o destino. Você confirma.',
    needsContent: 'Escreva o pedido ou anexe algo antes.',
    suggestion: (project: string) => `Sugestão: ${project}`,
    noProject: 'Nenhum projeto se encaixa. Escolha o destino.',
    use: 'Usar este projeto',
    dismiss: 'Ignorar',
    cost: (cost: string) => `A leitura custou ${cost}.`,
    failed: 'Não deu para descobrir o destino.',
  },
} as const;
