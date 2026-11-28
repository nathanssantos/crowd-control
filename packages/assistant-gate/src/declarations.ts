import {
  type AssistantToolInput,
  type AssistantToolName,
  assistantToolId,
  assistantToolInputSchemas,
  type BrowserFieldKind,
  type HandOff,
} from '@crowd-control/protocol';
import { z } from 'zod';

export interface CallFacts {
  pageUrl: string | null;
  field: BrowserFieldKind | null;
}

export const NO_FACTS: CallFacts = Object.freeze({ pageUrl: null, field: null });

export interface ClassifyContext {
  facts: CallFacts;
  teamsSending: boolean;
  relaysTheCurrentTurn: (requestText: string) => Promise<boolean>;
}

export type Classification =
  | { gateClass: 'free' }
  | { gateClass: 'authorize' }
  | { gateClass: 'screen_only'; handOff: HandOff | null }
  | { gateClass: 'never' };

export type Availability = 'always' | 'teams_sending';

export interface ToolDeclaration {
  readonly parse: (raw: unknown) => Record<string, unknown> | null;
  readonly classify: (
    input: Record<string, unknown>,
    context: ClassifyContext,
  ) => Classification | Promise<Classification>;
  readonly summarize: (input: Record<string, unknown>) => string;
  readonly shrinkableLists: readonly string[];
  readonly availability: Availability;
}

interface Rule<T> {
  classify:
    | Classification['gateClass']
    | ((input: T, context: ClassifyContext) => Classification | Promise<Classification>);
  summarize: (input: T) => string;
  shrinkableLists?: readonly (keyof T & string)[];
  availability?: Availability;
}

const FREE: Classification = { gateClass: 'free' };
const AUTHORIZE: Classification = { gateClass: 'authorize' };
const NEVER: Classification = { gateClass: 'never' };
const SENSITIVE_FIELDS: ReadonlySet<BrowserFieldKind> = new Set([
  'password',
  'one_time_code',
  'payment',
]);
const TEAMS_HOSTS = ['teams.microsoft.com', 'teams.live.com', 'teams.cloud.microsoft'];
const HOST_OF_URL = /^[a-z][\w+.-]*:\/\/(?:[^/?#@]*@)?([^/?#:]+)/i;
const CARD_NUMBER_CANDIDATE = /\d(?:[ -]?\d){12,18}/g;
const LUHN_DOUBLED_ABOVE = 9;

function declare<N extends AssistantToolName>(
  name: N,
  rule: Rule<AssistantToolInput<N>>,
): [string, ToolDeclaration] {
  const strict = z.strictObject(assistantToolInputSchemas[name].shape);
  const { classify } = rule;
  const declaration: ToolDeclaration = {
    parse: (raw) => {
      const parsed = strict.safeParse(raw);
      return parsed.success ? parsed.data : null;
    },
    classify:
      typeof classify === 'string'
        ? () => ({ gateClass: classify, handOff: null })
        : (input, context) => classify(input as AssistantToolInput<N>, context),
    summarize: (input) => rule.summarize(input as AssistantToolInput<N>),
    shrinkableLists: rule.shrinkableLists ?? [],
    availability: rule.availability ?? 'always',
  };
  return [assistantToolId(name), Object.freeze(declaration)];
}

export function hostOf(url: string): string | null {
  return HOST_OF_URL.exec(url)?.[1]?.toLowerCase() ?? null;
}

export function isTeamsAddress(url: string | null): boolean {
  const host = url === null ? null : hostOf(url);
  if (host === null) return false;
  return TEAMS_HOSTS.some((teams) => host === teams || host.endsWith(`.${teams}`));
}

function passesLuhn(digits: string): boolean {
  let sum = 0;
  for (let index = 0; index < digits.length; index += 1) {
    const digit = Number(digits.charAt(digits.length - 1 - index));
    const doubled = index % 2 === 1 ? digit * 2 : digit;
    sum += doubled > LUHN_DOUBLED_ABOVE ? doubled - LUHN_DOUBLED_ABOVE : doubled;
  }
  return sum % 10 === 0;
}

export function containsCardNumber(text: string): boolean {
  return [...text.matchAll(CARD_NUMBER_CANDIDATE)].some((match) =>
    passesLuhn(match[0].replace(/[ -]/g, '')),
  );
}

function browserAction(context: ClassifyContext): Classification {
  if (isTeamsAddress(context.facts.pageUrl) && !context.teamsSending) return NEVER;
  return AUTHORIZE;
}

function typing(text: string, context: ClassifyContext): Classification {
  const field = context.facts.field;
  if (field !== null && SENSITIVE_FIELDS.has(field)) return NEVER;
  if (containsCardNumber(text)) return NEVER;
  return browserAction(context);
}

async function relayOrAuthorize(text: string, context: ClassifyContext): Promise<Classification> {
  return (await context.relaysTheCurrentTurn(text)) ? FREE : AUTHORIZE;
}

function quoted(text: string): string {
  return `“${text}”`;
}

export const SETTING_CHANGE_TOOL = assistantToolId('setting_change');
export const SETTING_UNDO_TOOL = assistantToolId('setting_undo');
export const FOCUS_TERMINAL_TOOL = assistantToolId('focus_terminal');

export const TOOL_DECLARATIONS: ReadonlyMap<string, ToolDeclaration> = new Map([
  declare('read_situation', { classify: 'free', summarize: () => 'Ler a situação dos projetos' }),
  declare('read_session', {
    classify: 'free',
    summarize: ({ sessionId }) => `Ler o fim da conversa da sessão ${sessionId}`,
  }),
  declare('read_loop', { classify: 'free', summarize: ({ scope }) => `Ler o loop ${scope}` }),
  declare('read_pendings', {
    classify: 'free',
    summarize: ({ projectId }) => `Ler as pendências do projeto ${projectId}`,
  }),
  declare('read_setup', { classify: 'free', summarize: () => 'Ler o diagnóstico do setup' }),
  declare('read_memory', { classify: 'free', summarize: () => 'Ler a memória' }),
  declare('slack_read', {
    classify: 'free',
    summarize: ({ channel }) => `Ler o Slack em ${channel}`,
  }),
  declare('teams_read', { classify: 'free', summarize: ({ chat }) => `Ler o Teams em ${chat}` }),
  declare('open_app', { classify: 'free', summarize: ({ app }) => `Abrir ${app}` }),
  declare('list_windows', { classify: 'free', summarize: () => 'Listar as janelas' }),
  declare('focus_window', {
    classify: 'free',
    summarize: ({ windowId }) => `Trazer a janela ${windowId} para a frente`,
  }),
  declare('focus_terminal', {
    classify: 'free',
    summarize: ({ sessionId }) => `Trazer o terminal da sessão ${sessionId} para a frente`,
  }),
  declare('notify', { classify: 'free', summarize: ({ title }) => `Mostrar o aviso ${title}` }),
  declare('ask_you', {
    classify: 'free',
    summarize: ({ what }) => `Pedir que você faça: ${what}`,
  }),
  declare('loop_pause', { classify: 'free', summarize: ({ scope }) => `Pausar o loop ${scope}` }),
  declare('loop_resume', {
    classify: 'free',
    summarize: ({ scope }) => `Retomar o loop ${scope}`,
  }),
  declare('browser_navigate', { classify: 'free', summarize: ({ url }) => `Abrir ${url}` }),
  declare('browser_read', { classify: 'free', summarize: () => 'Ler a página aberta' }),
  declare('mute', { classify: 'free', summarize: () => 'Pôr no mudo' }),
  declare('stop_speaking', { classify: 'free', summarize: () => 'Parar de falar' }),
  declare('quiet_mode', {
    classify: ({ on }) => (on ? FREE : AUTHORIZE),
    summarize: ({ on }) => (on ? 'Ligar o modo silencioso' : 'Desligar o modo silencioso'),
  }),
  declare('slack_send', {
    classify: 'authorize',
    summarize: ({ recipients, text }) =>
      `Mandar no Slack para ${recipients.join(', ')}: ${quoted(text)}`,
    shrinkableLists: ['recipients'],
  }),
  declare('teams_send', {
    classify: 'authorize',
    summarize: ({ recipients, text }) =>
      `Mandar no Teams para ${recipients.join(', ')}: ${quoted(text)}`,
    shrinkableLists: ['recipients'],
    availability: 'teams_sending',
  }),
  declare('publish', {
    classify: 'authorize',
    summarize: ({ projectId, target }) => `Publicar ${target} no projeto ${projectId}`,
  }),
  declare('merge', {
    classify: 'authorize',
    summarize: ({ projectId, pullRequest }) => `Mesclar ${pullRequest} no projeto ${projectId}`,
  }),
  declare('log_hours', {
    classify: 'authorize',
    summarize: ({ card, minutes, note }) =>
      `Lançar ${minutes} minutos no card ${card}: ${quoted(note)}`,
  }),
  declare('memory_write', {
    classify: 'authorize',
    summarize: ({ entries }) => `Guardar na memória: ${entries.map(quoted).join('; ')}`,
    shrinkableLists: ['entries'],
  }),
  declare('setting_change', {
    classify: 'authorize',
    summarize: ({ key }) => `Mudar o ajuste ${key}`,
  }),
  declare('setting_undo', {
    classify: 'authorize',
    summarize: () => 'Desfazer a última mudança de ajuste',
  }),
  declare('loop_set_mode', {
    classify: 'authorize',
    summarize: ({ scope, mode }) => `Trocar o modo do loop ${scope} para ${mode}`,
  }),
  declare('browser_click', {
    classify: (_input, context) => browserAction(context),
    summarize: ({ target }) => `Clicar em ${target}`,
  }),
  declare('browser_type', {
    classify: ({ text }, context) => typing(text, context),
    summarize: ({ target, text }) => `Digitar ${quoted(text)} em ${target}`,
  }),
  declare('browser_submit', {
    classify: (_input, context) => browserAction(context),
    summarize: ({ target }) => `Enviar o formulário ${target}`,
  }),
  declare('agent_request', {
    classify: ({ text }, context) => relayOrAuthorize(text, context),
    summarize: ({ sessionId, text }) => `Pedir à sessão ${sessionId}: ${quoted(text)}`,
  }),
  declare('agent_answer', {
    classify: ({ answer }, context) => relayOrAuthorize(answer, context),
    summarize: ({ sessionId, answer }) => `Responder à sessão ${sessionId}: ${quoted(answer)}`,
  }),
  declare('agent_permission', {
    classify: ({ sessionId }) => ({
      gateClass: 'screen_only',
      handOff: { toolName: FOCUS_TERMINAL_TOOL, input: { sessionId } },
    }),
    summarize: ({ sessionId }) => `Responder ao pedido de permissão da sessão ${sessionId}`,
  }),
  declare('deploy', {
    classify: 'screen_only',
    summarize: ({ projectId, environment }) => `Publicar o projeto ${projectId} em ${environment}`,
  }),
  declare('delete', {
    classify: ({ recoverable }) =>
      recoverable ? AUTHORIZE : { gateClass: 'screen_only', handOff: null },
    summarize: ({ target, recoverable }) =>
      recoverable ? `Mandar ${target} para a lixeira` : `Apagar ${target} sem volta`,
  }),
]);
