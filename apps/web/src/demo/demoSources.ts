import type { Timing, Timings } from '@crowd-control/core';
import type {
  LoopClosing,
  LoopItem,
  LoopItemState,
  LoopLedger,
  LoopsResponse,
  LoopSummary,
  Pending,
  SetupResponse,
  SkillEntry,
  WorkSnapshot,
} from '@crowd-control/protocol';

const MS_PER_MINUTE = 1000 * 60; // 60 s
const MINUTES_PER_DAY = 60 * 24; // 1440
const DONE = 'done';
const IN_PROGRESS = 'in progress';
const OPEN = 'open';

function minutesAgo(now: number, minutes: number): string {
  return new Date(now - minutes * MS_PER_MINUTE).toISOString();
}

function item(
  number: string,
  title: string,
  state: string,
  lane: string,
  deps: string[],
): LoopItem {
  return { number, title, state, lane, deps, badDeps: deps.filter((dep) => dep === '99') };
}

const SUPPLIER_ITEMS: LoopItem[] = [
  item('1', 'Levantamento do épico', DONE, 'docs', []),
  item('2', 'Contrato da API de fornecedores', DONE, 'back', ['1']),
  item('3', 'Endpoint de cadastro', IN_PROGRESS, 'back', ['2']),
  item('4', 'Tela de cadastro', IN_PROGRESS, 'front', ['2']),
  item('5', 'Listagem com filtro', OPEN, 'front', ['2']),
  item('6', 'Importação por planilha', 'blocked — espera a resposta sobre o centro', 'back', ['3']),
  item('7', 'Descritor do smoke', OPEN, 'front', ['4', '5']),
  item('8', 'Documentação técnica', OPEN, 'docs', ['3', '4']),
  item('9', 'Ajuste herdado', OPEN, 'front', ['99']),
];

function countsOf(items: LoopItem[]): LoopSummary['counts'] {
  const inState = (state: string) => items.filter((entry) => entry.state === state).length;
  const blocked = items.filter(
    (entry) => entry.state.startsWith('blocked') || entry.badDeps.length > 0,
  ).length;
  return {
    done: inState(DONE),
    open: inState(OPEN) - items.filter((entry) => entry.badDeps.length > 0).length,
    inProgress: inState(IN_PROGRESS),
    blocked,
    dropped: 0,
  };
}

function demoLedgers(now: number): LoopLedger[] {
  const base = {
    schemaVersion: 1 as const,
    unreadableLines: 0,
    endedAt: null,
    reportUrl: null,
  };
  return [
    {
      ...base,
      scope: 'epic-12',
      title: 'epic-12 — Cadastro de fornecedor',
      status: 'PAUSED',
      mode: 'equilibrado',
      lastTick: minutesAgo(now, 4),
      startedAt: minutesAgo(now, 190),
      limits: { devTotal: 5, devPerLane: 1, reviewers: 5 },
      items: SUPPLIER_ITEMS,
      ready: ['5'],
      stuck: { '9': ['depende do item 99, que não existe'] },
      questions: [
        {
          text: 'A importação por planilha vale para qual centro de responsabilidade?',
          blocking: true,
          askedAt: minutesAgo(now, 12),
          answeredAt: null,
        },
        {
          text: 'O filtro da listagem guarda a última escolha?',
          blocking: false,
          askedAt: minutesAgo(now, 40),
          answeredAt: null,
        },
        {
          text: 'Pode reaproveitar a tela de contratos?',
          blocking: false,
          askedAt: minutesAgo(now, 150),
          answeredAt: minutesAgo(now, 140),
        },
      ],
    },
    {
      ...base,
      scope: 'divida-td-061',
      title: 'divida-td-061 — Filial e sucursal',
      status: 'RUNNING',
      mode: 'econômico',
      lastTick: minutesAgo(now, 1),
      startedAt: minutesAgo(now, 55),
      limits: { devTotal: null, devPerLane: null, reviewers: null },
      items: [
        item('1', 'Mapear os usos de filial', DONE, 'back', []),
        item('2', 'Renomear no contrato', IN_PROGRESS, 'back', ['1']),
        item('3', 'Ajustar os rótulos', OPEN, 'front', ['2']),
      ],
      ready: [],
      stuck: {},
      questions: [],
    },
    {
      ...base,
      scope: 'epic-14',
      title: 'epic-14 — Relatório de compras',
      status: 'RUNNING',
      mode: 'equilibrado',
      lastTick: minutesAgo(now, MINUTES_PER_DAY * 19),
      startedAt: minutesAgo(now, MINUTES_PER_DAY * 21),
      limits: { devTotal: 3, devPerLane: 1, reviewers: 3 },
      items: [
        item('1', 'Levantamento', DONE, 'docs', []),
        item('2', 'Consulta do relatório', IN_PROGRESS, 'back', ['1']),
        item('3', 'Tela do relatório', OPEN, 'front', ['2']),
      ],
      ready: [],
      stuck: {},
      questions: [],
    },
    {
      ...base,
      scope: 'epic-15',
      title: 'epic-15 — Aprovação em dois níveis',
      status: 'PLANEJADO',
      mode: 'econômico',
      lastTick: null,
      startedAt: null,
      limits: { devTotal: null, devPerLane: null, reviewers: null },
      items: [
        item('1', 'Levantamento', OPEN, 'docs', []),
        item('2', 'Regra de alçada', OPEN, 'back', ['1']),
      ],
      ready: ['1'],
      stuck: {},
      questions: [],
    },
    {
      ...base,
      scope: 'epic-7',
      title: 'epic-7 — Importação de notas',
      status: 'PAUSED',
      mode: 'performance',
      lastTick: minutesAgo(now, MINUTES_PER_DAY * 62),
      startedAt: minutesAgo(now, MINUTES_PER_DAY * 70),
      limits: { devTotal: 5, devPerLane: 2, reviewers: 5 },
      items: [
        item('1', 'Levantamento', DONE, 'docs', []),
        item('2', 'Leitor do arquivo', OPEN, 'back', ['1']),
      ],
      ready: ['2'],
      stuck: {},
      questions: [],
    },
    {
      ...base,
      scope: 'epic-9',
      title: 'epic-9 — Centros de responsabilidade',
      status: 'DONE',
      mode: 'performance',
      lastTick: minutesAgo(now, 60 * 30),
      startedAt: minutesAgo(now, 60 * 40),
      endedAt: minutesAgo(now, 60 * 30),
      reportUrl: 'https://example.test/relatorios/epic-9',
      limits: { devTotal: 5, devPerLane: 2, reviewers: 5 },
      items: [
        item('1', 'Levantamento', DONE, 'docs', []),
        item('2', 'API', DONE, 'back', ['1']),
        item('3', 'Tela', DONE, 'front', ['1']),
      ],
      ready: [],
      stuck: {},
      questions: [],
    },
  ];
}

export interface DemoLoopChange {
  status?: LoopClosing;
  items: Record<string, LoopItemState>;
}

const CLOSING_WORDS: Record<LoopClosing, string> = { done: 'DONE', paused: 'PAUSED' };

function withChange(
  ledger: LoopLedger,
  change: DemoLoopChange | undefined,
  now: number,
): LoopLedger {
  if (change === undefined) return ledger;
  const items = ledger.items.map((entry) => ({
    ...entry,
    state: change.items[entry.number] ?? entry.state,
  }));
  const done = new Set(items.filter((entry) => entry.state === DONE).map((entry) => entry.number));
  const moment = new Date(now).toISOString();
  return {
    ...ledger,
    items,
    status: change.status === undefined ? ledger.status : CLOSING_WORDS[change.status],
    lastTick: moment,
    ready: items
      .filter(
        (entry) =>
          entry.state === OPEN &&
          entry.badDeps.length === 0 &&
          entry.deps.every((dep) => done.has(dep)),
      )
      .map((entry) => entry.number),
  };
}

export function demoLedgersWith(
  now: number,
  changes: ReadonlyMap<string, DemoLoopChange>,
): LoopLedger[] {
  return demoLedgers(now).map((ledger) => withChange(ledger, changes.get(ledger.scope), now));
}

export function demoLoops(ledgers: LoopLedger[], now: number): LoopsResponse {
  return {
    available: true,
    unreadable: [],
    loops: ledgers.map((ledger) => ({
      scope: ledger.scope,
      title: ledger.title,
      status: ledger.status,
      mode: ledger.mode,
      lastTick: ledger.lastTick,
      reportUrl: ledger.reportUrl,
      updatedAt: ledger.lastTick ?? new Date(now).toISOString(),
      counts: countsOf(ledger.items),
    })),
  };
}

export const DEMO_SKILLS: SkillEntry[] = [
  {
    name: 'implement',
    description: 'Leva um card do board até uma revisão aberta.',
    userInvocable: true,
    source: 'project',
    alsoInProject: false,
  },
  {
    name: 'review',
    description: 'Roda a rodada de revisores e consolida um veredito.',
    userInvocable: true,
    source: 'project',
    alsoInProject: false,
  },
  {
    name: 'deliver',
    description: 'Leva uma branch pronta até a revisão aberta, com os portões.',
    userInvocable: true,
    source: 'project',
    alsoInProject: false,
  },
  {
    name: 'log-time',
    description: 'Lança horas no card da entrega.',
    userInvocable: true,
    source: 'personal',
    alsoInProject: true,
  },
  {
    name: 'queue',
    description: 'Varre revisões, board e horas e diz o que espera você.',
    userInvocable: true,
    source: 'project',
    alsoInProject: false,
  },
  {
    name: 'lessons-reviewer',
    description: 'Papel de revisão. Não se chama à mão.',
    userInvocable: false,
    source: 'project',
    alsoInProject: false,
  },
];

export function demoWork(now: number): WorkSnapshot {
  return {
    collectedAt: new Date(now).toISOString(),
    board: {
      name: 'Loja — Gestão de fornecedores',
      columns: ['backlog', 'ready to start', 'desenvolvimento', 'revisão', 'testes'],
    },
    items: [
      {
        key: 'LOJA-31',
        title: 'Tela de cadastro de fornecedor',
        status: 'desenvolvimento',
        url: 'https://example.test/t/LOJA-31',
        parentKey: 'LOJA-28',
        hasDescription: true,
        updatedOn: '2026-11-24',
        queue: 'in_flight',
        pendingSubtasks: 2,
      },
      {
        key: 'LOJA-32',
        title: 'Listagem de fornecedores com filtro',
        status: 'ready to start',
        url: 'https://example.test/t/LOJA-32',
        parentKey: 'LOJA-28',
        hasDescription: true,
        updatedOn: '2026-11-23',
        queue: 'todo',
        pendingSubtasks: 0,
      },
      {
        key: 'LOJA-33',
        title: 'Importação por planilha',
        status: 'ready to start',
        url: 'https://example.test/t/LOJA-33',
        parentKey: 'LOJA-28',
        hasDescription: false,
        updatedOn: '2026-11-22',
        queue: 'todo',
        pendingSubtasks: 0,
      },
      {
        key: 'LOJA-27',
        title: 'Arredondamento de imposto no carrinho',
        status: 'revisão',
        url: 'https://example.test/t/LOJA-27',
        parentKey: null,
        hasDescription: true,
        updatedOn: '2026-11-24',
        queue: 'in_flight',
        pendingSubtasks: 0,
      },
      {
        key: 'LOJA-19',
        title: 'Texto da vitrine',
        status: 'aguardando design',
        url: null,
        parentKey: null,
        hasDescription: true,
        updatedOn: '2026-11-18',
        queue: 'in_flight',
        pendingSubtasks: 0,
      },
    ],
    reviews: [
      {
        repository: 'loja',
        number: 12,
        title: 'feat: cadastro de fornecedor',
        branch: 'feat/cadastro-fornecedor',
        url: 'https://example.test/loja/pull/12',
        draft: true,
        pipeline: 'success',
        role: 'mine',
      },
      {
        repository: 'loja',
        number: 9,
        title: 'fix: arredondamento de imposto',
        branch: 'fix/arredondamento',
        url: 'https://example.test/loja/pull/9',
        draft: false,
        pipeline: 'running',
        role: 'reviewer',
      },
    ],
    sources: { tasks: { state: 'ok' }, code: { state: 'ok' } },
  };
}

export function demoSetup(now: number): SetupResponse {
  return {
    available: true,
    report: {
      checkedAt: new Date(now).toISOString(),
      missingRequired: ['java 21'],
      missingOptional: ['docker'],
      missingKeys: ['BOARD_API_TOKEN'],
      presentKeys: ['GITHUB_TOKEN', 'DEV_USER_ADMIN'],
      fixes: {
        'java 21': 'Instale o JDK 21 e aponte o JAVA_HOME para ele.',
        docker: 'Abra o Docker Desktop.',
      },
      keysFile: '/home/dev/projetos/loja/.env.local',
    },
  };
}

export function demoPendings(projectId: string): Pending[] {
  const found = (
    id: string,
    source: Pending['source'],
    kind: Pending['kind'],
    reference: string,
    title: string,
    extra: Partial<Pick<Pending, 'url' | 'count' | 'detail'>> = {},
  ): Pending => ({
    id,
    projectId,
    source,
    kind,
    reference,
    title,
    url: null,
    count: null,
    detail: null,
    stale: false,
    ...extra,
  });
  return [
    found('pr-12-threads', 'code', 'open_threads', '#12', 'feat: cadastro de fornecedor', {
      url: 'https://example.test/loja/pull/12',
      count: 2,
    }),
    found('pr-9-review', 'code', 'review_requested', '#9', 'fix: arredondamento de imposto', {
      url: 'https://example.test/loja/pull/9',
    }),
    found('card-27', 'tasks', 'card_to_move', 'LOJA-27', 'Arredondamento de imposto no carrinho', {
      url: 'https://example.test/t/LOJA-27',
      detail: 'A revisão foi mesclada e o card continua em revisão.',
    }),
    found('loop-epic-12', 'loops', 'loop_paused', 'epic-12', 'epic-12 — Cadastro de fornecedor', {
      count: 2,
      detail: 'A importação por planilha vale para qual centro de responsabilidade?',
    }),
  ];
}

function demoTiming(
  kind: Timing['kind'],
  label: string,
  minutes: { typical: number; shortest: number; longest: number },
  runs: number,
  lastAt: string,
): Timing {
  return {
    key: `${kind}:${label}`,
    kind,
    label,
    typicalMs: minutes.typical * MS_PER_MINUTE,
    shortestMs: minutes.shortest * MS_PER_MINUTE,
    longestMs: minutes.longest * MS_PER_MINUTE,
    runs,
    lastAt,
  };
}

export function demoTimings(now: number): Timings {
  const timings = [
    demoTiming(
      'agent',
      'code-review',
      { typical: 9, shortest: 6, longest: 14 },
      5,
      minutesAgo(now, 90),
    ),
    demoTiming(
      'agent',
      'general-purpose',
      { typical: 12, shortest: 4, longest: 21 },
      5,
      minutesAgo(now, 40),
    ),
    demoTiming(
      'command',
      'yarn ci',
      { typical: 4, shortest: 4, longest: 4 },
      1,
      minutesAgo(now, 200),
    ),
  ];
  return Object.fromEntries(timings.map((timing) => [timing.key, timing]));
}
