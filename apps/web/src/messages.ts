import type { FlowNodeState } from '@crowd-control/protocol';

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

const LOOP_MODE_WORDS: Partial<Record<string, string>> = {
  economic: 'econômico',
  balanced: 'equilibrado',
  performance: 'performance',
};

interface Noun {
  one: string;
  many: string;
}

function sentenceStart(text: string): string {
  return text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1);
}

function wakeListeningLabel(wakePhrase: string): string {
  return `Escutar o "${sentenceStart(wakePhrase)}"`;
}

function plural(count: number, { one, many }: Noun): string {
  return count === 1 ? `1 ${one}` : `${count} ${many}`;
}

function watchFrequency(minutes: number): string {
  if (minutes === 0) return 'nunca';
  if (minutes === 60) return 'a cada hora';
  return `a cada ${minutes} min`;
}

function hooksKept(count: number): string {
  if (count === 0) return 'Nada do que já está no arquivo muda.';
  if (count === 1) return 'O hook que você já tem fica como está.';
  return `Os ${count} hooks que você já tem ficam como estão.`;
}

const BYTES_PER_MEGABYTE = 1000 * 1000;

function megabytes(bytes: number): string {
  return `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(bytes / BYTES_PER_MEGABYTE)} MB`;
}

export const messages = {
  productName: 'Crowd Control',
  close: 'Fechar',
  retry: 'Tentar de novo',
  loading: 'Carregando…',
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
  },

  flow: {
    states: FLOW_STATE_WORDS,
    assumed: 'suposto',
    inside: (count: number) => `${count} dentro`,
    dependsOn: 'Depende de',
    zoomIn: 'Aproximar',
    zoomOut: 'Afastar',
    fitAll: 'Enquadrar tudo',
    presentation: 'Apresentação',
    graph: 'Grafo',
    list: 'Lista',
    loadingGraph: 'Carregando o grafo…',
    noLane: 'Sem frente',
  },

  loops: {
    title: (project: string) => `Loops de ${project}`,
    loading: 'Lendo os loops…',
    unavailable: 'Este projeto não tem a skill de loop.',
    empty: 'Nenhum loop neste projeto ainda.',
    allDone: 'Todos os loops deste projeto estão concluídos.',
    showDone: 'Mostrar concluídos',
    doneCount: (count: number) => plural(count, { one: 'concluído', many: 'concluídos' }),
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
        plural(counts.done, { one: 'pronto', many: 'prontos' }),
        plural(counts.open, { one: 'aberto', many: 'abertos' }),
        `${counts.inProgress} em curso`,
        plural(counts.blocked, { one: 'bloqueado', many: 'bloqueados' }),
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
    resuming: 'Retomando…',
    updated: (when: string) => `atualizado ${when}`,
    lastTick: (when: string) => `última batida ${when}`,
    limitDevelopers: (count: number) => `até ${count} em desenvolvimento`,
    limitPerLane: (count: number) => `${count} por frente`,
    limitReviewers: (count: number) => plural(count, { one: 'revisor', many: 'revisores' }),
    noLimits: 'sem limite de agentes',
    paused: 'O loop está pausado e espera você.',
    stalled: (since: string) => `Este loop parou sem ser fechado. A última batida foi ${since}.`,
    stalledNoTick: 'Este loop parou sem ser fechado.',
    questions: 'Perguntas abertas',
    questionsSummary: (open: number, blocking: number) =>
      `${plural(open, { one: 'pergunta aberta', many: 'perguntas abertas' })}, ${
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
    notFound: 'Este loop não existe mais.',
    loadFailed: 'Não deu para ler o loop.',
    listFailed: 'Não deu para listar os loops.',
    backToList: 'Todos os loops',
    report: 'Relatório de entrega',
  },

  accounts: {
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
    stepSignIn: (label: string) => `O Claude Code abre e pede o login. Entre com a conta ${label}.`,
    stepCheck: (label: string) => `Feche o Claude Code e clique em Conferir ${label}.`,
    signInHere: 'Ou entre pela configuração da máquina',
    noSecrets: 'O painel não vê nem guarda a senha ou o token desta conta.',
    mcpAgain:
      'Servidores MCP adicionados no seu usuário precisam ser adicionados de novo nesta conta.',
    cautionCode:
      'O código dos projetos em que uma conta trabalha passa por ela. Numa conta pessoal, confira a opção de treino da conta e a regra da sua empresa.',
  },

  unknownProject: {
    title: 'Projeto não encontrado',
    description: 'Ele pode ter sido removido do painel.',
  },

  setup: {
    title: (project: string) => `Configuração de ${project}`,
    tabs: 'Partes da configuração',
    stepsTab: 'Passos',
    connectionsTab: 'Conexões',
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
    next: 'Próximo passo',
    failed: 'Não deu para conferir a máquina.',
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

  command: {
    copy: 'Copiar comando',
    copied: 'Comando copiado.',
    copyFailed: 'Não deu para copiar. Selecione o comando e copie.',
  },

  terminal: {
    opening: 'Abrindo o terminal…',
    openFailed: 'O terminal não abriu.',
    sentTitle: 'Terminal aberto no VS Code',
    sent: 'O VS Code abre um terminal com o comando. Termine por lá.',
    yoursTitle: 'Rode o comando num terminal',
    stepFolder: 'Abra um terminal nesta pasta:',
    stepCommand: 'Rode este comando:',
    stepCheck: 'Quando terminar, clique em Conferir.',
    check: 'Conferir',
    checking: 'Conferindo…',
    close: 'Fechar',
  },

  machine: {
    title: 'Configuração desta máquina',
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

  settings: {
    title: 'Configurações',
    featuresTitle: 'Funções',
    featuresNote: 'Uma função desligada não roda nada em segundo plano e sai do VS Code.',
    features: {
      needsYou: {
        label: 'Precisa de você',
        description: 'O que espera por você: sessões paradas, revisões, cards e loops pausados.',
      },
      sessions: {
        label: 'Sessões',
        description: 'As sessões do Claude Code abertas no terminal.',
      },
      loops: {
        label: 'Loops',
        description: 'Os loops dos projetos e o que muda neles.',
      },
      assistant: {
        label: 'Assistente',
        description: 'A voz, o microfone, o rosto e a sessão do assistente.',
      },
    },
    alertsTitle: 'Avisos',
    alertsToggle: 'Avisar quando um agente espera você',
    alertsToggleDescription: 'O Mac toca e mostra uma notificação, mesmo com esta tela fechada.',
    testAlert: 'Testar aviso',
    testAlertSent: 'Aviso enviado.',
    testAlertFailed: 'O aviso de teste não saiu.',
    saveFailed: 'Não deu para gravar a configuração.',
    watchLabel: 'Conferir as fontes sozinho',
    watchNote: 'O painel lê suas revisões, cards e loops de tempo em tempo. Ele só lê.',
    watchEvery: watchFrequency,
    switching: 'Troca de conta',
    switchAlone: 'Trocar de conta sozinho',
    threshold: 'Trocar quando a sessão de 5 h passar de',
    percent: (value: number) => `${value}%`,
    cautionTerms:
      'Os termos do Claude não tratam da troca de conta ao atingir um limite. Ligar a troca automática é uma decisão sua.',
    assistantTitle: 'Assistente',
    requestDelay: 'Espera antes de mandar um pedido ao projeto',
    requestDelayValue: (ms: number) =>
      ms === 0
        ? 'na hora'
        : `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(ms / 1000)} s`,
    requestDelayHint:
      'O pedido aparece no rosto e vai sozinho depois desse tempo, a não ser que você diga "não" ou corrija.',
    assistantName: 'Nome',
    assistantNameHint: 'Como ele se apresenta. Muda a aba, o botão da barra de status e os avisos.',
    wakePhrases: 'Formas de chamar',
    wakePhrasesHint: 'Use {nome} onde entra o nome.',
    wakePhrase: (index: number) => `Forma de chamar ${index}`,
    removeWakePhrase: (phrase: string) => `Tirar "${phrase}"`,
    addWakePhrase: 'Adicionar forma de chamar',
    shortWakePhrase: (phrase: string) =>
      `"${phrase}" é curta demais. Uma frase de três ou quatro sílabas dispara menos à toa.`,
    stopPhrases: 'Palavras que fazem ele calar',
    stopPhrasesHint:
      'Separadas por vírgula. A chamada também faz ele calar. Calar não interrompe o trabalho.',
    closingPhrases: 'Palavras que encerram a conversa',
    closingPhrasesHint:
      'Separadas por vírgula. Ele volta a dormir na hora e não responde a elas. O trabalho em andamento continua.',
    conversationIdle: 'Silêncio que encerra a conversa',
    seconds: (seconds: number) => `${String(seconds)} s`,
    wakeByVoice: wakeListeningLabel,
    wakeByVoiceDescription:
      'Ligado, o microfone fica aberto só para esperar a chamada. Desligado, o microfone fica fechado: você liga pelo botão Ligação.',
    nameWatermark: 'Nome ao fundo',
    nameWatermarkDescription:
      'Ligado, o nome do assistente aparece grande e discreto atrás da linha.',
    voiceOn: 'Voz',
    voiceOnDescription: 'Desligada, ele responde só em texto. Nada é sintetizado.',
    speechVolume: 'Volume da voz',
    home: 'Pasta da casa',
    homeHint:
      'Vazio usa a pasta "assistant" dentro da pasta dos projetos. A personalidade e a memória moram lá.',
    personaPathHint: 'Vazio usa o .claude/assistant.md da pasta dos projetos.',
    allowedConnectors: 'Conectores liberados',
    allowedConnectorsHint:
      'Os conectores do claude.ai que ele usa, separados por vírgula. Vazio libera todos os conectados.',
    secretFiles: 'Arquivos de segredo',
    secretFilesHint:
      'Por projeto. Só os nomes: ele sabe que o arquivo existe. Pode ler: ele lê o conteúdo.',
    secretFilesOf: (project: string) => `Arquivos de segredo de ${project}`,
    secretFilesNames: 'Só os nomes',
    secretFilesRead: 'Pode ler',
    teamsSending: 'Enviar mensagens no Teams',
    teamsSendingDescription:
      'Desligado, ele só lê o Teams. Ligado, cada envio ainda pede a sua autorização.',
    model: 'Modelo',
    voice: 'Voz',
    personaPath: 'Arquivo da personalidade',
    listeningHours: 'Ouvir só num horário',
    listeningHoursDescription:
      'Fora do horário, a chamada por voz não acorda. O botão continua valendo.',
    listeningFrom: 'Das',
    listeningTo: 'Até',
    weekdays: ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'],
    weekdaysLabel: 'Dias da semana',
  },

  voices: {
    control: (voice: string) => `Voz: ${voice}`,
    preview: (voice: string) => `Ouvir a voz ${voice}`,
    listLabel: 'Voz',
    listen: 'Ouvir',
    download: 'Baixar',
    installingShort: 'Baixando…',
    install: (voice: string, bytes: number) => `Baixar a voz ${voice} (${megabytes(bytes)})`,
    languages: {
      'pt-BR': 'Português (Brasil)',
      'en-US': 'Inglês (Estados Unidos)',
      'en-GB': 'Inglês (Reino Unido)',
    },
    accents: {
      'pt-BR': 'brasileiro',
      'en-US': 'americano',
      'en-GB': 'britânico',
    },
    grade: (grade: string) => `nota ${grade}`,
    toDownload: (bytes: number) => `baixar ${megabytes(bytes)}`,
    installing: (voice: string, bytes: number) => `Baixando a voz ${voice} (${megabytes(bytes)})…`,
    refusals: {
      tls: 'A voz não baixou: o certificado da conexão foi recusado. Confira se a VPN está ligada e tente de novo.',
      checksum: 'A voz baixada veio diferente do esperado e foi descartada. Tente de novo.',
      network:
        'A voz não baixou: o servidor das vozes não respondeu. Confira a conexão e tente de novo.',
      unknown_voice: 'Essa voz não está mais no catálogo.',
      other: 'A voz não baixou. Tente de novo.',
    },
    samplePortuguese: (name: string) => `Olá, eu sou ${name}. É assim que eu falo.`,
    sampleEnglish: (name: string) => `Hello, I'm ${name}. This is how I sound.`,
    answerLanguage: 'Língua das respostas',
    answerLanguages: {
      voice: 'A mesma da voz',
      'pt-BR': 'Sempre em português',
      en: 'Sempre em inglês',
    },
    screenStaysPortuguese:
      'Com uma voz em inglês, as respostas e a legenda vêm em inglês. Os textos da tela continuam em português.',
  },
  assistant: {
    states: {
      idle: 'Pronto',
      listening: 'Ouvindo',
      thinking: 'Pensando',
      speaking: 'Falando',
      waiting: 'Esperando você',
      muted: 'No mudo',
      handed_over: 'No Claude Code',
      unavailable: 'Indisponível',
    },
    call: 'Ligação',
    callHint: (open: boolean) =>
      open
        ? 'Ligação aberta: fale à vontade. Clique para encerrar.'
        : 'Toque para ligar, ou segure para falar uma frase.',
    wakeListening: wakeListeningLabel,
    wakeListeningHint: ({ on, wakePhrase }: { on: boolean; wakePhrase: string }) =>
      on
        ? `Escutando o "${sentenceStart(wakePhrase)}". Clique para parar de escutar.`
        : `Não está escutando: o microfone fica fechado. Clique para escutar o "${sentenceStart(wakePhrase)}".`,
    stop: 'Calar',
    circleHints: {
      call: (open: boolean) => (open ? 'Desligar' : 'Ligar'),
      wakeListening: (on: boolean) => (on ? 'Parar de escutar' : 'Escutar'),
      stop: 'Calar',
      stopWork: 'Parar',
      mode: (auto: boolean) => (auto ? 'Modo: automático' : 'Modo: manual'),
      conversationMode: (mode: string) => `Modo do Claude Code: ${mode}`,
      model: (model: string) => `Modelo: ${model}`,
      effort: (effort: string) => `Esforço: ${effort.toLocaleLowerCase('pt-BR')}`,
      noEffort: 'Sem nível de esforço',
      openInClaudeCode: 'Abrir no Claude Code',
      openingInClaudeCode: 'Abrindo no Claude Code',
      handedOver: 'Aberta no Claude Code',
      sendNow: 'Mandar agora',
      cancelRequest: 'Cancelar',
    },
    volume: 'Volume da voz',
    volumeButton: 'Volume e voz',
    voiceSwitchHint: (on: boolean, percent: number) =>
      on
        ? `Voz ligada, volume em ${String(percent)}%. Clique para desligar.`
        : 'Voz desligada: a resposta vem só em texto. Clique para ligar.',
    stopHint: 'Calar a voz.',
    stopWork: 'Parar',
    stopWorkHint: (name: string) => `Parar: cala a voz e interrompe o que ${name} está fazendo.`,
    modeLabel: (auto: boolean) => (auto ? 'Modo automático' : 'Modo manual'),
    modeHint: (auto: boolean) =>
      auto
        ? 'Automático: você pede, ele faz. Só para no que é arriscado ou fora do pedido. Clique para o manual.'
        : 'Manual: cada ação pede o seu sim. Clique para o automático.',
    modelLabel: 'Modelo',
    effortLabel: 'Esforço',
    efforts: {
      default: 'Padrão do modelo',
      low: 'Baixo',
      medium: 'Médio',
      high: 'Alto',
      xhigh: 'Muito alto',
      max: 'Máximo',
    } as Record<string, string>,
    modelControl: (model: string) => `Modelo: ${model}`,
    notReadYet: 'ainda não lido',
    optionsReadOnly: 'Essa conversa roda fora do VS Code: o modelo e o esforço não mudam daqui.',
    readOnlyControl: (control: string, reason: string) => `${control}. ${reason}`,
    modelHint: (model: string, next: string) => `Modelo: ${model}. Clique para ${next}.`,
    effortControl: (effort: string) => `Esforço: ${effort}`,
    effortHint: (effort: string, next: string) => `Esforço: ${effort}. Clique para ${next}.`,
    effortNotAccepted: (model: string) =>
      `${model} não aceita o esforço escolhido; vale o padrão dele.`,
    noEffort: (model: string) => `${model} não tem nível de esforço.`,
    modelChanged: (model: string) => `Modelo: ${model}. Vale a partir da próxima fala.`,
    effortChanged: (effort: string) => `Esforço: ${effort}. Vale a partir da próxima fala.`,
    modeChanged: (auto: boolean) => (auto ? 'Modo automático ligado.' : 'Modo manual ligado.'),
    conversationModes: {
      default: 'padrão',
      acceptEdits: 'aceitar edições',
      plan: 'plano',
      auto: 'automático',
      bypassPermissions: 'sem permissões',
    } as Record<string, string>,
    conversationModeHints: {
      default: 'Claude Code no modo padrão: cada ação pede o seu sim.',
      acceptEdits:
        'Claude Code aceitando edições: muda os arquivos sem perguntar, e o resto pede o seu sim.',
      plan: 'Claude Code no modo de plano: lê e planeja, sem mudar nada.',
      auto: 'Claude Code no modo automático: faz, e só para no que é arriscado.',
      bypassPermissions: 'Claude Code sem permissões: faz tudo sem perguntar.',
    } as Record<string, string>,
    conversationModeElse: (mode: string) => `Claude Code no modo ${mode}.`,
    conversationModeNotReadYet: 'O modo do Claude Code ainda não foi lido.',
    conversationModeControl: (mode: string) => `Modo do Claude Code: ${mode}`,
    conversationModeReadOnly: 'O modo muda no próprio Claude Code, com shift+tab.',
    percent: (value: number) => `${String(value)}%`,
    voiceOn: 'Voz',
    voiceOnDescription: 'Desligada, ele responde só em texto. Nada é sintetizado.',
    voiceOff: 'Sem voz: a resposta vem só em texto.',
    openInClaudeCode: 'Abrir no Claude Code',
    openInClaudeCodeFromCircle: 'Abrir no Claude Code',
    openingInClaudeCode: 'Abrindo no Claude Code…',
    openInClaudeCodeFailed: 'A conversa não abriu no Claude Code.',
    runInTerminal: 'Rode este comando num terminal para abrir a conversa:',
    noVsCodeWindow:
      'Nenhuma janela do VS Code com a extensão respondeu. Rode este comando num terminal para abrir a conversa:',
    handedOver: 'Também aberta no Claude Code. O que você fala ou digita aparece nos dois lugares.',
    showTerminal: 'Mostrar o terminal',
    itemsTitle: 'Esperando a sua autorização',
    itemAuthorize: 'Pede autorização',
    itemScreenOnly: 'Só na tela',
    itemScreenOnlyHint: 'Por voz não vale: só o clique aprova.',
    itemChange: (before: string, after: string) => `De ${before} para ${after}`,
    approve: 'Aprovar',
    deny: 'Negar',
    approveItem: (summary: string) => `Aprovar: ${summary}`,
    denyItem: (summary: string) => `Negar: ${summary}`,
    answerFailed: 'A resposta não chegou ao serviço.',
    conversationOpen: 'Em conversa, pode falar',
    newProjectConversation: 'Conversa nova no projeto',
    onProjectConversation: (project: string, title: string) =>
      `na conversa ${title} do projeto ${project}`,
    pendingTitle: 'Pedido esperando',
    sendNow: 'Mandar agora',
    sendNowHint: 'Mandar agora (Enter)',
    cancelRequest: 'Cancelar o pedido',
    cancelRequestHint: 'Cancelar o pedido (Esc)',
    pendingTo: (project: string, title: string | null) =>
      title === null
        ? `para o projeto ${project}`
        : `para a conversa ${title} do projeto ${project}`,
    pendingAnnounced: (text: string, destination: string) =>
      `Pedido esperando, ${destination}: ${text}. Vai sozinho em instantes. Enter manda agora, Esc cancela.`,
    pendingInTheCircle: (text: string, destination: string) =>
      `Pedido esperando, ${destination}: ${text}`,
    pendingCorrected: (text: string) => `Pedido corrigido: ${text}`,
    speechRate: 'Ritmo da fala',
    speechRateHint: '1,00×: o ritmo da própria voz',
    inputDevice: 'Entrada',
    outputDevice: 'Saída',
    automaticDevice: 'Automático (padrão do Mac)',
    unavailableDevice: (name: string) => `${name} (indisponível)`,
    speechRateValue: (rate: number) =>
      `${new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(rate)}×`,
    unavailable: {
      no_voice_pipeline: 'A voz ainda não está instalada nesta máquina.',
      no_brain: 'O cérebro ainda não está instalado nesta máquina.',
      voice_starting: 'A voz está ligando. Espere alguns segundos.',
      helper_missing: 'Falta o ajudante do Mac. Rode pnpm helper:build e reinicie o serviço.',
      voice_environment_missing:
        'Falta o ambiente da voz. Rode pnpm voice:setup e reinicie o serviço.',
      models_missing: 'Faltam os modelos da voz. Rode pnpm voice:setup e reinicie o serviço.',
      voice_start_failed: 'A voz não ligou. Veja o log do serviço e reinicie o serviço.',
      microphone_silent:
        'O microfone não está mandando som. Confira a permissão do microfone para o ajudante e o dispositivo de entrada.',
      microphone_permission:
        'O microfone está negado para o Crowd Control. Ligue "Crowd Control" em Ajustes do Sistema > Privacidade e Segurança > Microfone.',
      microphone_permission_pending: 'Responda ao pedido do macOS para usar o microfone.',
    },
    microphoneTaken: (by: string) =>
      `${by} está usando o microfone. A escuta volta quando ele soltar.`,
    outsideHours: 'Fora do horário de escuta. O botão Falar continua valendo.',
    personaProblem: (where: string, what: string) =>
      `A personalidade tem um erro ${where}: ${what} Vale a última versão válida.`,
    personaLine: (line: number) => (line === 0 ? 'no arquivo' : `na linha ${line}`),
    personaProblems: {
      no_header: 'falta o cabeçalho entre as linhas ---.',
      unclosed_header: 'o cabeçalho não fecha com ---.',
      not_a_setting: 'a linha não é "nome: valor".',
      unknown_setting: 'esse ajuste não existe.',
      repeated_setting: 'esse ajuste aparece duas vezes.',
      not_a_number: 'o valor precisa ser um número.',
      out_of_range: 'o valor vai de 0 a 100.',
      missing_setting: 'falta um ajuste.',
      not_a_choice: 'esse valor não é uma das opções.',
      unreadable: 'não deu para ler o arquivo.',
    },
    actionFailed: 'O assistente não respondeu ao pedido.',
  },

  screens: {
    title: 'Telas do Crowd Control',
    machine: 'Esta máquina',
    noProjects: 'Nenhum projeto ainda.',
    loops: 'Loops',
    setup: 'Configuração do projeto',
    adapter: 'Adaptador',
  },

  addProject: {
    breadcrumb: 'Pasta atual',
    root: 'Raiz',
    up: 'Subir um nível',
    foldersLabel: 'Subpastas',
    hasClaudeConfig: 'Tem configuração do Claude Code',
    emptyFolder: 'Esta pasta não tem subpastas.',
    listFailed: 'Não deu para listar esta pasta.',
  },

  observation: {
    title: 'Sessões do terminal',
    intro:
      'O Claude Code do terminal pode avisar o painel do que acontece: sessão que começa, espera você ou termina. A sessão aparece na lista "Sessões" do VS Code, só para leitura.',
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
    keepsYours: hooksKept,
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
      'Com o serviço fora do ar, o terminal segue igual: o aviso se perde e nada aparece.',
    ],
    install: 'Gravar os hooks',
    update: 'Gravar a versão nova',
    installing: 'Gravando…',
    installNote: 'O painel grava só depois deste clique. Dá para desfazer.',
    installed: 'Gravado. Sessões novas do terminal já aparecem na lista "Sessões" do VS Code.',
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
} as const;
