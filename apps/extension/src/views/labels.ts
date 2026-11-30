export const SESSION_STATES = {
  working: 'Trabalhando',
  waiting: 'Espera você',
  idle: 'Pronta',
  failed: 'Falhou',
  unknown: 'Sem notícia',
} as const;

export const WAIT_KINDS = {
  question: 'Pergunta',
  permission: 'Permissão',
  other: 'Espera',
} as const;

export const PENDING_KINDS = {
  review_requested: 'Revisão pedida a você',
  open_threads: 'Threads abertas',
  changes_requested: 'Mudança pedida',
  pipeline_failed: 'Pipeline falhou',
  conflicts: 'Conflito com a base',
  ready_to_merge: 'Aprovada e verde: pode mesclar',
  card_rejected: 'Card rejeitado',
  card_to_move: 'Card atrás do código',
  loop_paused: 'Loop pausado',
  loop_finished: 'Loop terminou',
  source_failed: 'Fonte fora do ar',
} as const;

export const TEXTS = {
  product: 'Crowd Control',
  untitledSession: 'Sessão sem título',
  answerInTheTerminal: 'Responda no terminal.',
  options: 'Opções',
  lastActivity: 'Última atividade',
  folder: 'Pasta',
  pendingOther: 'Pendência',
  nothingWaits: 'Nada espera por você.',
  alertsOff: 'Avisos desligados.',
  setupNeeded: 'Configurar o projeto',
  readingLoops: 'Lendo os loops…',
  noLoops: 'Nenhum loop nos projetos.',
  dismissedGroup: 'Dispensadas',
  dismissedHint: 'O que você deu como resolvido. Volta sozinho se mudar.',
  dismissedOne: 'Dispensada',
  noSessions: 'Nenhuma sessão aberta no terminal.',
  searching: 'Procurando o serviço…',
  starting: 'Subindo o serviço…',
  disconnected: 'Sem conexão com o serviço.',
  subagents: (count: number) => plural(count, { one: 'subagente', many: 'subagentes' }),
  attachedTo: (assistantName: string) => `Ligada a ${assistantName}`,
  waitingInPlace: (count: number) => (count === 1 ? '1 espera' : `${String(count)} esperam`),
  sessionsInPlace: (count: number) => plural(count, { one: 'sessão', many: 'sessões' }),
  waitingCount: (count: number) =>
    count === 1 ? '1 coisa espera por você' : `${String(count)} coisas esperam por você`,
} as const;

const ENDS_A_SENTENCE = /[.!?:…]$/;

export function sentences(parts: readonly string[]): string {
  return parts
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .map((part) => (ENDS_A_SENTENCE.test(part) ? part : `${part}.`))
    .join(' ');
}

function plural(count: number, forms: { one: string; many: string }): string {
  return `${String(count)} ${count === 1 ? forms.one : forms.many}`;
}

export interface Warner {
  warn: (message: string) => void;
}

export function lookUp<Known extends string>(options: {
  labels: Readonly<Record<Known, string>>;
  value: string;
  fallback: string;
  log: Warner;
}): string {
  const { labels, value, fallback, log } = options;
  if (Object.hasOwn(labels, value)) return labels[value as Known];
  log.warn(`O serviço mandou "${value}", que a extensão não conhece. Usando "${fallback}".`);
  return fallback;
}
