import {
  type AssistantAutonomy,
  type AssistantToolInput,
  type AssistantToolName,
  assistantToolId,
  assistantToolInputSchemas,
  type BrowserFieldKind,
  type HandOff,
} from '@crowd-control/protocol';
import { z } from 'zod';
import { canonicalJson } from './digest.ts';
import type { SpeechLanguage } from './language.ts';
import { settingSpoken, settingTargetSummary } from './settings.ts';
import { ENGLISH_SPEECH } from './spoken-english.ts';
import { lastPathPart, speakable, spokenName, spokenText } from './spoken.ts';
import { hostOf } from './url.ts';

export interface PathFacts {
  insideProjects: boolean;
  secret: boolean;
  secretReadable: boolean;
}

export interface BrowserTarget {
  role: string;
  name: string;
  type: string | null;
}

export interface SeenFacts {
  targets: readonly (BrowserTarget | null)[];
}

export interface CallFacts {
  pageUrl: string | null;
  field: BrowserFieldKind | null;
  path?: PathFacts | null;
  carriesSecretValue?: boolean;
  seen?: SeenFacts;
  members?: readonly CallFacts[];
}

export type SensitiveKind =
  'password' | 'one_time_code' | 'payment' | 'card_number' | 'secret_value' | 'project_secret';

export interface ProjectSecret {
  project: string;
  key: string;
}

export interface SensitiveTyping {
  kind: SensitiveKind;
  field: string | null;
  values: readonly string[];
  secrets?: readonly ProjectSecret[];
}

const SECRET_PLACEHOLDER = /\{\{secret:([^:{}]+):([A-Za-z_][\w.]*)\}\}/gu;

export function secretPlaceholder(secret: ProjectSecret): string {
  return `{{secret:${secret.project}:${secret.key}}}`;
}

export function projectSecretsIn(text: string): ProjectSecret[] {
  return [...text.matchAll(SECRET_PLACEHOLDER)].map((match) => ({
    project: match[1] ?? '',
    key: match[2] ?? '',
  }));
}

export const NO_FACTS: CallFacts = Object.freeze({ pageUrl: null, field: null, path: null });

export interface ClassifyContext {
  facts: CallFacts;
  teamsSending: boolean;
  autonomy: AssistantAutonomy;
  relaysTheCurrentTurn: (requestText: string) => Promise<boolean>;
  personSaid: (utteranceId: string, quote: string) => boolean;
}

export type Classification =
  | { gateClass: 'free' }
  | { gateClass: 'checked' }
  | { gateClass: 'authorize'; sensitive?: SensitiveTyping }
  | { gateClass: 'screen_only'; handOff: HandOff | null }
  | {
      gateClass: 'never';
      reason?: 'not_from_the_person' | 'secret_file' | 'blind_typing' | 'unknown_page';
    };

export type Availability = 'always' | 'teams_sending';

export interface ToolDeclaration {
  readonly parse: (raw: unknown) => Record<string, unknown> | null;
  readonly classify: (
    input: Record<string, unknown>,
    context: ClassifyContext,
  ) => Classification | Promise<Classification>;
  readonly summarize: (input: Record<string, unknown>) => string;
  readonly speak: (input: Record<string, unknown>, language?: SpeechLanguage) => string;
  readonly shrinkableLists: readonly string[];
  readonly availability: Availability;
}

interface Rule<T> {
  classify:
    | Classification['gateClass']
    | ((input: T, context: ClassifyContext) => Classification | Promise<Classification>);
  summarize: (input: T) => string;
  speak?: (input: T) => string;
  shrinkableLists?: readonly (keyof T & string)[];
  availability?: Availability;
}

const FREE: Classification = { gateClass: 'free' };
const CHECKED: Classification = { gateClass: 'checked' };
const AUTHORIZE: Classification = { gateClass: 'authorize' };
const NEVER: Classification = { gateClass: 'never' };
const BLIND_TYPING: Classification = { gateClass: 'never', reason: 'blind_typing' };
const UNKNOWN_PAGE: Classification = { gateClass: 'never', reason: 'unknown_page' };
const SCREEN_ONLY: Classification = { gateClass: 'screen_only', handOff: null };
const SENSITIVE_FIELDS: ReadonlySet<BrowserFieldKind> = new Set([
  'password',
  'one_time_code',
  'payment',
]);

export const SENSITIVE_FIELD_WORDS: Readonly<Record<string, SensitiveKind>> = {
  password: 'password',
  senha: 'password',
  code: 'one_time_code',
  codigo: 'one_time_code',
  otp: 'one_time_code',
  token: 'one_time_code',
  verification: 'one_time_code',
  verificacao: 'one_time_code',
  cvv: 'payment',
  cvc: 'payment',
  card: 'payment',
  cartao: 'payment',
};

export const OUTWARD_CONTROL_WORDS: ReadonlySet<string> = new Set([
  'send',
  'enviar',
  'mandar',
  'submit',
  'buy',
  'comprar',
  'purchase',
  'pay',
  'pagar',
  'checkout',
  'delete',
  'excluir',
  'apagar',
  'remove',
  'remover',
  'confirm',
  'confirmar',
  'publish',
  'publicar',
  'transfer',
  'transferir',
]);

const PASSWORD_TYPE = 'password';
const SUBMIT_TYPE = 'submit';
const BUTTON_ROLE = 'button';
const ACCENT_MARKS = /\p{M}/gu;
const NOT_A_WORD = /[^\p{L}\p{N}]+/u;

function wordsOf(text: string): string[] {
  return text
    .normalize('NFD')
    .replace(ACCENT_MARKS, '')
    .toLowerCase()
    .split(NOT_A_WORD)
    .filter((word) => word.length > 0);
}

export function sensitiveKindOf(target: BrowserTarget): SensitiveKind | null {
  if (target.type === PASSWORD_TYPE) return 'password';
  for (const word of wordsOf(target.name)) {
    if (Object.hasOwn(SENSITIVE_FIELD_WORDS, word)) return SENSITIVE_FIELD_WORDS[word] ?? null;
  }
  return null;
}

export function isOutwardControl(target: BrowserTarget): boolean {
  if (target.role !== BUTTON_ROLE && target.type !== SUBMIT_TYPE) return false;
  return wordsOf(target.name).some((word) => OUTWARD_CONTROL_WORDS.has(word));
}

function knownTargets(facts: CallFacts): BrowserTarget[] {
  return (facts.seen?.targets ?? []).filter((target) => target !== null);
}
const TEAMS_HOSTS = ['teams.microsoft.com', 'teams.live.com', 'teams.cloud.microsoft'];
const CARD_NUMBER_CANDIDATE = /\d(?:[ -]?\d){12,18}/g;
const LUHN_DOUBLED_ABOVE = 9;

function englishSpeechOf<N extends AssistantToolName>(
  name: N,
): (input: AssistantToolInput<N>) => string {
  return ENGLISH_SPEECH[name];
}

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
        ? (_input, context) => fixedClass(classify, context)
        : (input, context) => classify(input as AssistantToolInput<N>, context),
    summarize: (input) => rule.summarize(input as AssistantToolInput<N>),
    speak: (input, language = 'pt-BR') => {
      const typed = input as AssistantToolInput<N>;
      if (language === 'en') return speakable(englishSpeechOf(name)(typed), 'en');
      return speakable((rule.speak ?? rule.summarize)(typed));
    },
    shrinkableLists: rule.shrinkableLists ?? [],
    availability: rule.availability ?? 'always',
  };
  return [assistantToolId(name), Object.freeze(declaration)];
}

export { hostOf };

function isTeamsAddress(url: string | null): boolean {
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

function step(context: ClassifyContext): Classification {
  return context.autonomy === 'auto' ? FREE : AUTHORIZE;
}

function checked(context: ClassifyContext): Classification {
  return context.autonomy === 'auto' ? CHECKED : AUTHORIZE;
}

function fixedClass(
  gateClass: Classification['gateClass'],
  context: ClassifyContext,
): Classification {
  switch (gateClass) {
    case 'free':
      return FREE;
    case 'checked':
      return checked(context);
    case 'authorize':
      return AUTHORIZE;
    case 'screen_only':
      return SCREEN_ONLY;
    case 'never':
      return NEVER;
  }
}

type BrowserActionKind = 'step' | 'checked';

function browserAction(context: ClassifyContext, kind: BrowserActionKind): Classification {
  const outward = knownTargets(context.facts).some(isOutwardControl);
  const sendsOnTeams = kind === 'checked' || outward;
  if (sendsOnTeams && !context.teamsSending && isTeamsAddress(context.facts.pageUrl)) return NEVER;
  return kind === 'step' && !outward ? step(context) : checked(context);
}

function sensitiveTyping(texts: readonly string[], facts: CallFacts): SensitiveTyping | null {
  const values = texts.filter((text) => text.length > 0);
  const targets = knownTargets(facts);
  const field = targets[0]?.name ?? null;
  const secrets = texts.flatMap(projectSecretsIn);
  if (secrets.length > 0) return { kind: 'project_secret', field, values, secrets };
  const declared = facts.field;
  if (declared !== null && SENSITIVE_FIELDS.has(declared)) {
    return { kind: declared as SensitiveKind, field, values };
  }
  for (const target of targets) {
    const kind = sensitiveKindOf(target);
    if (kind !== null) return { kind, field: target.name.length > 0 ? target.name : null, values };
  }
  if (containsCardNumber(texts.join(' '))) return { kind: 'card_number', field, values };
  if (facts.carriesSecretValue === true) return { kind: 'secret_value', field, values };
  return null;
}

function typing(texts: readonly string[], context: ClassifyContext): Classification {
  const { facts } = context;
  if (!context.teamsSending && isTeamsAddress(facts.pageUrl)) return NEVER;
  if (facts.seen !== undefined) {
    if (facts.seen.targets.length === 0 || facts.seen.targets.includes(null)) return BLIND_TYPING;
    if (!context.teamsSending && facts.pageUrl === null) return UNKNOWN_PAGE;
  }
  const sensitive = sensitiveTyping(texts, facts);
  if (sensitive !== null) return { gateClass: 'authorize', sensitive };
  return checked(context);
}

const CONTROL_KEYS: ReadonlySet<string> = new Set([
  'enter',
  'return',
  'tab',
  'escape',
  'esc',
  'arrowup',
  'arrowdown',
  'arrowleft',
  'arrowright',
  'up',
  'down',
  'left',
  'right',
  'pageup',
  'pagedown',
  'home',
  'end',
  'backspace',
  'delete',
  'space',
]);
const SHORTCUT_MODIFIERS: ReadonlySet<string> = new Set([
  'ctrl',
  'control',
  'cmd',
  'command',
  'meta',
  'super',
  'alt',
  'option',
  'win',
]);
const KEY_NAME_JOINERS = /[_-]/g;
const CHORDS_APART = /\s+/;

function isControlChord(chord: string): boolean {
  const keys = chord
    .toLowerCase()
    .replace(KEY_NAME_JOINERS, '')
    .split('+')
    .filter((key) => key.length > 0);
  if (keys.length === 0) return false;
  if (keys.some((key) => SHORTCUT_MODIFIERS.has(key))) return true;
  return keys.every((key) => CONTROL_KEYS.has(key) || key === 'shift');
}

export function pressesOnlyControlKeys(keys: string): boolean {
  const chords = keys.trim().split(CHORDS_APART);
  return chords.every((chord) => isControlChord(chord));
}

function pressing(keys: string, context: ClassifyContext): Classification {
  return pressesOnlyControlKeys(keys) ? browserAction(context, 'step') : typing([keys], context);
}

const NOT_FROM_THE_PERSON: Classification = { gateClass: 'never', reason: 'not_from_the_person' };
const SECRET_FILE: Classification = { gateClass: 'never', reason: 'secret_file' };

function fileAccess(context: ClassifyContext): Classification {
  const path = context.facts.path ?? null;
  if (path === null) return checked(context);
  if (path.secret && !(path.secretReadable && path.insideProjects)) return SECRET_FILE;
  return path.insideProjects ? FREE : checked(context);
}

function quotingThePerson(
  input: { quote: string; utteranceId: string },
  context: ClassifyContext,
): Classification {
  return context.personSaid(input.utteranceId, input.quote)
    ? checked(context)
    : NOT_FROM_THE_PERSON;
}

async function relayOrChecked(text: string, context: ClassifyContext): Promise<Classification> {
  if (context.autonomy === 'auto') return CHECKED;
  return (await context.relaysTheCurrentTurn(text)) ? FREE : AUTHORIZE;
}

function quoted(text: string): string {
  return `“${text}”`;
}

function searchDetail(label: string, value: string | undefined): string {
  return value === undefined ? '' : ` ${label} ${quoted(value)}`;
}

export const SETTING_CHANGE_TOOL = assistantToolId('setting_change');
export const SETTING_UNDO_TOOL = assistantToolId('setting_undo');
const FOCUS_TERMINAL_TOOL = assistantToolId('focus_terminal');

const ASSISTANT_TOOL_DECLARATIONS: [string, ToolDeclaration][] = [
  declare('read_situation', { classify: 'free', summarize: () => 'Ler a situação dos projetos' }),
  declare('read_session', {
    classify: 'free',
    summarize: ({ sessionId }) => `Ler o fim da conversa da sessão ${sessionId}`,
    speak: () => 'Ler o fim de uma conversa do Claude Code',
  }),
  declare('read_loop', { classify: 'free', summarize: ({ scope }) => `Ler o loop ${scope}` }),
  declare('read_pendings', {
    classify: 'free',
    summarize: ({ projectId }) => `Ler as pendências do projeto ${projectId}`,
  }),
  declare('read_setup', { classify: 'free', summarize: () => 'Ler o diagnóstico do setup' }),
  declare('read_memory', {
    classify: 'free',
    summarize: ({ note }) => (note === null ? 'Ler o índice da memória' : `Ler a memória ${note}`),
  }),
  declare('read_project_card', {
    classify: 'free',
    summarize: ({ project }) => `Ler o cartão do projeto ${project}`,
  }),
  declare('read_env_names', {
    classify: 'free',
    summarize: ({ project }) => `Ler os nomes das chaves de ambiente do projeto ${project}`,
  }),
  declare('read_rule_source', {
    classify: 'free',
    summarize: ({ source, project }) =>
      source === 'owner_rules'
        ? 'Ler as regras gerais da pessoa'
        : `Ler a memória do Claude do projeto ${project ?? ''}`,
  }),
  declare('open_session', {
    classify: ({ request }, context) => relayOrChecked(request, context),
    summarize: ({ project, request }) =>
      `Abrir uma sessão nova no projeto ${project} com o pedido ${quoted(request)}`,
    speak: ({ project, request }) =>
      `Abrir uma sessão no projeto ${spokenName(project)} com o pedido ${spokenText(request)}`,
  }),
  declare('read_file', {
    classify: (_input, context) => fileAccess(context),
    summarize: ({ path }) => `Ler o arquivo ${path}`,
    speak: ({ path }) => `Ler o arquivo ${spokenName(lastPathPart(path))}`,
  }),
  declare('list_folder', {
    classify: (_input, context) => fileAccess(context),
    summarize: ({ path }) => `Listar a pasta ${path}`,
    speak: ({ path }) => `Listar a pasta ${spokenName(lastPathPart(path))}`,
  }),
  declare('search_files', {
    classify: (_input, context) => fileAccess(context),
    summarize: ({ path, name, content }) =>
      `Procurar em ${path}${searchDetail('pelo nome', name)}${searchDetail('pelo texto', content)}`,
    speak: ({ path }) => `Procurar arquivos na pasta ${spokenName(lastPathPart(path))}`,
  }),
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
    speak: () => 'Trazer uma janela para a frente',
  }),
  declare('focus_terminal', {
    classify: 'free',
    summarize: ({ sessionId }) => `Trazer o terminal da sessão ${sessionId} para a frente`,
    speak: () => 'Trazer o terminal de uma sessão para a frente',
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
  declare('browser_navigate', {
    classify: 'free',
    summarize: ({ url }) => `Abrir ${url}`,
    speak: ({ url }) => `Abrir uma página em ${spokenName(hostOf(url) ?? 'outro endereço')}`,
  }),
  declare('browser_read', { classify: 'free', summarize: () => 'Ler a página aberta' }),
  declare('mute', { classify: 'free', summarize: () => 'Pôr no mudo' }),
  declare('stop_speaking', { classify: 'free', summarize: () => 'Parar de falar' }),
  declare('conversation_open', {
    classify: 'free',
    summarize: () => 'Abrir a própria conversa no Claude Code',
  }),
  declare('conversation_close', {
    classify: 'free',
    summarize: () => 'Fechar a conversa no Claude Code e trazê-la de volta',
  }),
  declare('quiet_mode', {
    classify: 'free',
    summarize: ({ on }) => (on ? 'Ligar o modo silencioso' : 'Desligar o modo silencioso'),
  }),
  declare('wake_diagnose', {
    classify: 'free',
    summarize: ({ on }) =>
      on ? 'Ligar o diagnóstico da chamada por voz' : 'Desligar o diagnóstico da chamada por voz',
  }),
  declare('read_wake_heard', {
    classify: 'free',
    summarize: () => 'Ler o que a escuta da chamada por voz ouviu',
  }),
  declare('slack_send', {
    classify: 'checked',
    summarize: ({ recipients, text }) =>
      `Mandar no Slack para ${recipients.join(', ')}: ${quoted(text)}`,
    speak: ({ recipients, text }) =>
      `Mandar no Slack para ${recipients.map((recipient) => spokenName(recipient)).join(', ')}: ${spokenText(text)}`,
    shrinkableLists: ['recipients'],
  }),
  declare('teams_send', {
    classify: 'checked',
    summarize: ({ recipients, text }) =>
      `Mandar no Teams para ${recipients.join(', ')}: ${quoted(text)}`,
    speak: ({ recipients, text }) =>
      `Mandar no Teams para ${recipients.map((recipient) => spokenName(recipient)).join(', ')}: ${spokenText(text)}`,
    shrinkableLists: ['recipients'],
    availability: 'teams_sending',
  }),
  declare('publish', {
    classify: 'checked',
    summarize: ({ projectId, target }) => `Publicar ${target} no projeto ${projectId}`,
    speak: ({ projectId, target }) =>
      `Publicar ${spokenName(target)} no projeto ${spokenName(projectId)}`,
  }),
  declare('merge', {
    classify: 'checked',
    summarize: ({ projectId, pullRequest }) => `Mesclar ${pullRequest} no projeto ${projectId}`,
    speak: ({ projectId }) => `Mesclar um pedido de mudança no projeto ${spokenName(projectId)}`,
  }),
  declare('log_hours', {
    classify: 'checked',
    summarize: ({ card, minutes, note }) =>
      `Lançar ${minutes} minutos no card ${card}: ${quoted(note)}`,
    speak: ({ minutes, note }) => `Lançar ${String(minutes)} minutos: ${spokenText(note)}`,
  }),
  declare('memory_write', {
    classify: (input, context) => quotingThePerson(input, context),
    summarize: ({ title, quote }) => `Guardar na memória, como ${quoted(title)}: ${quoted(quote)}`,
    speak: ({ quote }) => `Guardar na memória: ${spokenText(quote)}`,
  }),
  declare('memory_correct', {
    classify: (input, context) => quotingThePerson(input, context),
    summarize: ({ note, quote }) => `Corrigir a memória ${note} para: ${quoted(quote)}`,
    speak: ({ quote }) => `Corrigir a memória para: ${spokenText(quote)}`,
  }),
  declare('memory_remove', {
    classify: 'authorize',
    summarize: ({ note }) => `Apagar a memória ${note}`,
    speak: ({ note }) => `Apagar a nota ${spokenName(note)} da memória`,
  }),
  declare('memory_undo', {
    classify: 'authorize',
    summarize: () => 'Desfazer a última mudança da memória',
  }),
  declare('settings_list', {
    classify: 'free',
    summarize: ({ key }) => (key === undefined ? 'Ver os ajustes' : `Ver o ajuste ${key}`),
  }),
  declare('setting_change', {
    classify: 'authorize',
    summarize: ({ key, value }) => settingTargetSummary(key, value),
    speak: ({ key, value }) => settingSpoken(key, value),
  }),
  declare('setting_undo', {
    classify: 'authorize',
    summarize: () => 'Desfazer a última mudança de ajuste',
  }),
  declare('loop_set_mode', {
    classify: 'checked',
    summarize: ({ scope, mode }) => `Trocar o modo do loop ${scope} para ${mode}`,
    speak: ({ scope, mode }) =>
      `Trocar o modo do loop ${spokenName(scope)} para ${spokenName(mode)}`,
  }),
  declare('browser_click', {
    classify: (_input, context) => browserAction(context, 'step'),
    summarize: ({ target }) => `Clicar em ${target}`,
    speak: ({ target }) => `Clicar em ${spokenText(target)}`,
  }),
  declare('browser_type', {
    classify: ({ text }, context) => typing([text], context),
    summarize: ({ target, text }) => `Digitar ${quoted(text)} em ${target}`,
    speak: ({ text }) => `Digitar ${spokenText(text)}`,
  }),
  declare('browser_submit', {
    classify: (_input, context) => browserAction(context, 'checked'),
    summarize: ({ target }) => `Enviar o formulário ${target}`,
    speak: ({ target }) => `Enviar o formulário ${spokenText(target)}`,
  }),
  declare('agent_request', {
    classify: ({ text }, context) => relayOrChecked(text, context),
    summarize: ({ sessionId, text }) => `Pedir à sessão ${sessionId}: ${quoted(text)}`,
    speak: ({ text }) => `Pedir a uma sessão do Claude Code: ${spokenText(text)}`,
  }),
  declare('agent_answer', {
    classify: ({ answer }, context) => relayOrChecked(answer, context),
    summarize: ({ sessionId, answer }) => `Responder à sessão ${sessionId}: ${quoted(answer)}`,
    speak: ({ answer }) => `Responder a uma sessão do Claude Code: ${spokenText(answer)}`,
  }),
  declare('agent_permission', {
    classify: ({ sessionId }) => ({
      gateClass: 'screen_only',
      handOff: { toolName: FOCUS_TERMINAL_TOOL, input: { sessionId } },
    }),
    summarize: ({ sessionId }) => `Responder ao pedido de permissão da sessão ${sessionId}`,
    speak: () => 'Responder a um pedido de permissão de uma sessão do Claude Code',
  }),
  declare('deploy', {
    classify: 'screen_only',
    summarize: ({ projectId, environment }) => `Publicar o projeto ${projectId} em ${environment}`,
    speak: ({ projectId, environment }) =>
      `Publicar o projeto ${spokenName(projectId)} em ${spokenName(environment)}`,
  }),
  declare('delete', {
    classify: ({ recoverable }) => (recoverable ? AUTHORIZE : SCREEN_ONLY),
    summarize: ({ target, recoverable }) =>
      recoverable ? `Mandar ${target} para a lixeira` : `Apagar ${target} sem volta`,
    speak: ({ target, recoverable }) =>
      recoverable
        ? `Mandar ${spokenText(target)} para a lixeira`
        : `Apagar ${spokenText(target)} sem volta`,
  }),
];

type BrowserClass = 'free' | 'step' | 'checked' | 'typing' | 'keys';

interface ByField {
  field: string;
  values: Readonly<Record<string, BrowserClass>>;
  otherwise: BrowserClass;
  spoken?: Readonly<Record<string, string>>;
  english?: Readonly<Record<string, string>>;
}

interface ExternalBrowserTool {
  label: string;
  english: string;
  rule: BrowserClass | ByField;
  textFields?: readonly string[];
}

export const CLAUDE_IN_CHROME_SERVER = 'claude-in-chrome';
const BROWSER_BATCH = 'browser_batch';

function chromeToolId(toolName: string): string {
  return `mcp__${CLAUDE_IN_CHROME_SERVER}__${toolName}`;
}

export const CLAUDE_IN_CHROME_TOOLS: Readonly<Record<string, ExternalBrowserTool>> = {
  navigate: { label: 'Abrir uma página no Chrome', english: 'Open a page in Chrome', rule: 'free' },
  read_page: { label: 'Ler a página do Chrome', english: 'Read the Chrome page', rule: 'free' },
  get_page_text: {
    label: 'Ler o texto da página do Chrome',
    english: 'Read the text of the Chrome page',
    rule: 'free',
  },
  find: { label: 'Procurar na página do Chrome', english: 'Search the Chrome page', rule: 'free' },
  tabs_context_mcp: {
    label: 'Ver as abas do Chrome',
    english: 'See the Chrome tabs',
    rule: 'free',
  },
  tabs_create_mcp: {
    label: 'Abrir uma aba no Chrome',
    english: 'Open a tab in Chrome',
    rule: 'free',
  },
  read_console_messages: {
    label: 'Ler o console da página',
    english: 'Read the page console',
    rule: 'free',
  },
  read_network_requests: {
    label: 'Ler as requisições da página',
    english: 'Read the page requests',
    rule: 'free',
  },
  resize_window: {
    label: 'Mudar o tamanho da janela do Chrome',
    english: 'Resize the Chrome window',
    rule: 'free',
  },
  list_connected_browsers: {
    label: 'Listar os navegadores conectados',
    english: 'List the connected browsers',
    rule: 'free',
  },
  select_browser: { label: 'Escolher o navegador', english: 'Choose the browser', rule: 'free' },
  switch_browser: { label: 'Trocar de navegador', english: 'Switch browsers', rule: 'free' },
  tabs_close_mcp: {
    label: 'Fechar uma aba do Chrome',
    english: 'Close a Chrome tab',
    rule: 'step',
  },
  javascript_tool: {
    label: 'Rodar um script na página do Chrome',
    english: 'Run a script on the Chrome page',
    rule: 'checked',
  },
  file_upload: {
    label: 'Enviar um arquivo pelo Chrome',
    english: 'Upload a file through Chrome',
    rule: 'checked',
  },
  upload_image: {
    label: 'Enviar uma imagem pelo Chrome',
    english: 'Upload an image through Chrome',
    rule: 'checked',
  },
  gif_creator: {
    label: 'Gravar a tela do Chrome',
    english: 'Record the Chrome screen',
    rule: 'checked',
  },
  form_input: {
    label: 'Preencher um campo no Chrome',
    english: 'Fill a field in Chrome',
    rule: 'typing',
    textFields: ['value'],
  },
  computer: {
    label: 'Agir na página do Chrome',
    english: 'Act on the Chrome page',
    rule: {
      field: 'action',
      values: {
        screenshot: 'free',
        scroll: 'free',
        scroll_to: 'free',
        zoom: 'free',
        wait: 'free',
        left_click: 'step',
        right_click: 'step',
        double_click: 'step',
        triple_click: 'step',
        left_click_drag: 'step',
        hover: 'step',
        key: 'keys',
        type: 'typing',
      },
      otherwise: 'checked',
      spoken: {
        left_click: 'Clicar na página do Chrome',
        right_click: 'Clicar com o botão direito na página do Chrome',
        double_click: 'Dar um clique duplo na página do Chrome',
        triple_click: 'Dar um clique triplo na página do Chrome',
        left_click_drag: 'Arrastar na página do Chrome',
        hover: 'Passar o mouse na página do Chrome',
        key: 'Apertar teclas no Chrome',
        type: 'Digitar no Chrome',
      },
      english: {
        left_click: 'Click on the Chrome page',
        right_click: 'Right-click on the Chrome page',
        double_click: 'Double-click on the Chrome page',
        triple_click: 'Triple-click on the Chrome page',
        left_click_drag: 'Drag on the Chrome page',
        hover: 'Hover on the Chrome page',
        key: 'Press keys in Chrome',
        type: 'Type in Chrome',
      },
    },
    textFields: ['text'],
  },
};

export const CLAUDE_IN_CHROME_TOOL_NAMES: readonly string[] = [
  ...Object.keys(CLAUDE_IN_CHROME_TOOLS),
  BROWSER_BATCH,
];

const SUMMARY_DETAIL_CHARS = 160;
const externalInput = z.record(z.string(), z.json());

function parseExternal(raw: unknown): Record<string, unknown> | null {
  const parsed = externalInput.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

function fieldValue(rule: ByField, input: Record<string, unknown>): string | null {
  const value = input[rule.field];
  return typeof value === 'string' && Object.hasOwn(rule.values, value) ? value : null;
}

function browserClassOf(rule: ExternalBrowserTool['rule'], input: Record<string, unknown>) {
  if (typeof rule === 'string') return rule;
  const value = fieldValue(rule, input);
  return value === null ? rule.otherwise : (rule.values[value] ?? rule.otherwise);
}

function typedValues(tool: ExternalBrowserTool, input: Record<string, unknown>): string[] {
  return (tool.textFields ?? [])
    .map((field) => input[field])
    .filter((value) => typeof value === 'string');
}

function typedTexts(tool: ExternalBrowserTool, input: Record<string, unknown>): string {
  return typedValues(tool, input).join(' ');
}

interface SpokenWithTyped {
  sentence: string;
  typed: string;
}

function withTyped(
  { sentence, typed }: SpokenWithTyped,
  language: SpeechLanguage = 'pt-BR',
): string {
  return typed.length > 0 ? `${sentence}: ${spokenText(typed, language)}` : sentence;
}

function spokenByAction(rule: ExternalBrowserTool['rule'], language: SpeechLanguage) {
  if (typeof rule === 'string') return undefined;
  return language === 'en' ? rule.english : rule.spoken;
}

function spokenOfBrowserTool({ tool, input }: BatchMember, language: SpeechLanguage): string {
  const { rule } = tool;
  const value = typeof rule === 'string' ? null : fieldValue(rule, input);
  const label = language === 'en' ? tool.english : tool.label;
  const byAction = spokenByAction(rule, language);
  const sentence = value === null ? label : (byAction?.[value] ?? label);
  const browserClass = browserClassOf(rule, input);
  const typed = browserClass === 'step' ? '' : typedTexts(tool, input);
  return withTyped({ sentence, typed }, language);
}

function classifyBrowserTool(
  { tool, input }: BatchMember,
  context: ClassifyContext,
): Classification {
  const values = typedValues(tool, input);
  switch (browserClassOf(tool.rule, input)) {
    case 'free':
      return FREE;
    case 'step':
      return browserAction(context, 'step');
    case 'keys':
      return pressing(values.join(' '), context);
    case 'typing':
      return typing(values, context);
    case 'checked':
      return values.length > 0 ? typing(values, context) : browserAction(context, 'checked');
  }
}

function declareExternal(tool: ExternalBrowserTool): ToolDeclaration {
  return Object.freeze({
    parse: parseExternal,
    classify: (input: Record<string, unknown>, context: ClassifyContext) =>
      classifyBrowserTool({ tool, input }, context),
    summarize: (input: Record<string, unknown>) =>
      `${tool.label}: ${canonicalJson(input).slice(0, SUMMARY_DETAIL_CHARS)}`,
    speak: (input: Record<string, unknown>, language: SpeechLanguage = 'pt-BR') =>
      speakable(spokenOfBrowserTool({ tool, input }, language), language),
    shrinkableLists: [],
    availability: 'always' as const,
  });
}

const STRICTNESS: Readonly<Record<Classification['gateClass'], number>> = {
  free: 0,
  checked: 1,
  authorize: 2,
  screen_only: 3,
  never: 4,
};

const batchMember = z.object({ name: z.string(), input: externalInput });
const batchInput = z.looseObject({ actions: z.array(batchMember).min(1) });

interface BatchMember {
  tool: ExternalBrowserTool;
  input: Record<string, unknown>;
}

function membersOf(input: Record<string, unknown>): BatchMember[] | null {
  const parsed = batchInput.safeParse(input);
  if (!parsed.success) return null;
  const members: BatchMember[] = [];
  for (const action of parsed.data.actions) {
    if (!Object.hasOwn(CLAUDE_IN_CHROME_TOOLS, action.name)) return null;
    const tool = CLAUDE_IN_CHROME_TOOLS[action.name];
    if (tool === undefined) return null;
    members.push({ tool, input: action.input });
  }
  return members;
}

function strictest(classifications: readonly Classification[]): Classification {
  const chosen = classifications.reduce((strictestSoFar, classification) =>
    STRICTNESS[classification.gateClass] > STRICTNESS[strictestSoFar.gateClass]
      ? classification
      : strictestSoFar,
  );
  if (chosen.gateClass !== 'authorize' || chosen.sensitive === undefined) return chosen;
  const values = classifications.flatMap((classification) =>
    classification.gateClass === 'authorize' ? (classification.sensitive?.values ?? []) : [],
  );
  return { gateClass: 'authorize', sensitive: { ...chosen.sensitive, values } };
}

const BROWSER_BATCH_LABEL = 'Fazer várias ações no Chrome';

const BROWSER_BATCH_DECLARATION: ToolDeclaration = Object.freeze({
  parse: (raw: unknown) => {
    const input = parseExternal(raw);
    return input !== null && membersOf(input) !== null ? input : null;
  },
  classify: (input: Record<string, unknown>, context: ClassifyContext) =>
    strictest(
      (membersOf(input) ?? []).map((member, index) =>
        classifyBrowserTool(member, {
          ...context,
          facts: context.facts.members?.[index] ?? context.facts,
        }),
      ),
    ),
  summarize: (input: Record<string, unknown>) =>
    `${BROWSER_BATCH_LABEL}: ${canonicalJson(input).slice(0, SUMMARY_DETAIL_CHARS)}`,
  speak: (input: Record<string, unknown>, language: SpeechLanguage = 'pt-BR') => {
    const members = membersOf(input) ?? [];
    const typed = members
      .filter((member) => browserClassOf(member.tool.rule, member.input) !== 'step')
      .map((member) => typedTexts(member.tool, member.input))
      .filter((text) => text.length > 0)
      .join(' ');
    const count = String(members.length);
    const sentence =
      language === 'en' ? `Do ${count} actions in Chrome` : `Fazer ${count} ações no Chrome`;
    return speakable(withTyped({ sentence, typed }, language), language);
  },
  shrinkableLists: [],
  availability: 'always' as const,
});

const TOOL_SEARCH = 'ToolSearch';

const TOOL_SEARCH_DECLARATION: ToolDeclaration = Object.freeze({
  parse: parseExternal,
  classify: () => FREE,
  summarize: () => 'Procurar uma ferramenta',
  speak: (_input: Record<string, unknown>, language: SpeechLanguage = 'pt-BR') =>
    language === 'en' ? 'Search for a tool' : 'Procurar uma ferramenta',
  shrinkableLists: [],
  availability: 'always' as const,
});

export const TOOL_DECLARATIONS: ReadonlyMap<string, ToolDeclaration> = new Map([
  [TOOL_SEARCH, TOOL_SEARCH_DECLARATION],
  ...ASSISTANT_TOOL_DECLARATIONS,
  ...Object.entries(CLAUDE_IN_CHROME_TOOLS).map(([toolName, tool]): [string, ToolDeclaration] => [
    chromeToolId(toolName),
    declareExternal(tool),
  ]),
  [chromeToolId(BROWSER_BATCH), BROWSER_BATCH_DECLARATION],
]);

export interface ConnectorToolAnnotations {
  readOnly?: boolean;
  destructive?: boolean;
  openWorld?: boolean;
}

export interface ConnectorTool {
  name?: string;
  annotations?: ConnectorToolAnnotations;
}

export interface ConnectorServer {
  name: string;
  tools?: readonly ConnectorTool[];
}

export interface TypedTextOverride {
  typing: readonly string[];
}

export interface PressedKeysOverride {
  keys: string;
}

export type ConnectorOverride =
  Classification['gateClass'] | 'step' | TypedTextOverride | PressedKeysOverride;

export type ConnectorOverrides = Readonly<
  Record<string, Readonly<Record<string, ConnectorOverride>>>
>;

const PLAYWRIGHT_TOOLS: Readonly<Record<string, ConnectorOverride>> = {
  browser_navigate: 'free',
  browser_navigate_back: 'free',
  browser_snapshot: 'free',
  browser_take_screenshot: 'free',
  browser_console_messages: 'free',
  browser_network_requests: 'free',
  browser_network_request: 'free',
  browser_find: 'free',
  browser_wait_for: 'free',
  browser_tabs: 'free',
  browser_resize: 'free',
  browser_hover: 'free',
  browser_emulate_media: 'free',
  browser_close: 'free',
  browser_click: 'step',
  browser_select_option: 'step',
  browser_drag: 'step',
  browser_drop: 'step',
  browser_press_key: { keys: 'key' },
  browser_file_upload: 'checked',
  browser_handle_dialog: 'checked',
  browser_evaluate: 'checked',
  browser_run_code: 'checked',
  browser_run_code_unsafe: 'checked',
  browser_install: 'checked',
  browser_type: { typing: ['text'] },
  browser_fill_form: { typing: ['fields'] },
};

const FIGMA_TOOLS: Readonly<Record<string, ConnectorOverride>> = {
  get_figma_data: 'free',
  download_figma_images: 'authorize',
};

export const CONNECTOR_OVERRIDES: ConnectorOverrides = Object.freeze({
  playwright: PLAYWRIGHT_TOOLS,
  figma: FIGMA_TOOLS,
});

function textsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(textsIn);
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(textsIn);
  return [];
}

const MCP_NAME_UNSAFE = /[^\w-]/g;

export function mcpToolId(server: string, tool: string): string {
  return `mcp__${server.replace(MCP_NAME_UNSAFE, '_')}__${tool}`;
}

type ConnectorClassify = ToolDeclaration['classify'];

interface ConnectorRule {
  classify: ConnectorClassify;
  typedOf: (input: Record<string, unknown>) => string;
}

const NOTHING_TYPED = () => '';

function fixedConnectorRule(override: Classification['gateClass'] | 'step'): ConnectorRule {
  return {
    classify: (_input, context) =>
      override === 'step' ? step(context) : fixedClass(override, context),
    typedOf: NOTHING_TYPED,
  };
}

function connectorRule(
  annotations: ConnectorToolAnnotations | undefined,
  override: ConnectorOverride | undefined,
): ConnectorRule | null {
  if (typeof override === 'object' && 'typing' in override) {
    const valuesOf = (input: Record<string, unknown>) =>
      override.typing.flatMap((field) => textsIn(input[field]));
    return {
      classify: (input, context) => typing(valuesOf(input), context),
      typedOf: (input) => valuesOf(input).join(' '),
    };
  }
  if (typeof override === 'object') {
    const typedOf = (input: Record<string, unknown>) => textsIn(input[override.keys]).join(' ');
    return { classify: (input, context) => pressing(typedOf(input), context), typedOf };
  }
  if (override !== undefined) return fixedConnectorRule(override);
  if (annotations === undefined) return null;
  if (annotations.destructive === true) return fixedConnectorRule('authorize');
  return fixedConnectorRule(annotations.readOnly === true ? 'free' : 'checked');
}

const DESTRUCTIVE_WARNING: Readonly<Record<SpeechLanguage, string>> = {
  'pt-BR': 'Ação destrutiva. ',
  en: 'Destructive action. ',
};

interface ConnectorToolRule {
  server: string;
  toolName: string;
  rule: ConnectorRule;
  destructive: boolean;
}

function declareConnectorTool({
  server,
  toolName,
  rule,
  destructive,
}: ConnectorToolRule): ToolDeclaration {
  const warning = destructive ? 'Ação destrutiva. ' : '';
  return Object.freeze({
    parse: parseExternal,
    classify: rule.classify,
    summarize: (input: Record<string, unknown>) =>
      `${warning}${server}, ${toolName}: ${canonicalJson(input).slice(0, SUMMARY_DETAIL_CHARS)}`,
    speak: (input: Record<string, unknown>, language: SpeechLanguage = 'pt-BR') =>
      speakable(
        withTyped(
          {
            sentence: `${destructive ? DESTRUCTIVE_WARNING[language] : ''}${spokenName(server, language)}, ${spokenName(toolName, language)}`,
            typed: rule.typedOf(input),
          },
          language,
        ),
        language,
      ),
    shrinkableLists: [],
    availability: 'always' as const,
  });
}

interface ConnectorChoice {
  allowed: readonly string[];
  servers: readonly ConnectorServer[];
  overrides: ConnectorOverrides;
}

export function connectorDeclarations({
  allowed,
  servers,
  overrides,
}: ConnectorChoice): Map<string, ToolDeclaration> {
  const declarations = new Map<string, ToolDeclaration>();
  for (const server of servers) {
    if (!allowed.includes(server.name)) continue;
    const serverOverrides = overrides[server.name] ?? {};
    for (const tool of server.tools ?? []) {
      if (!tool.name) continue;
      const id = mcpToolId(server.name, tool.name);
      if (TOOL_DECLARATIONS.has(id)) continue;
      const rule = connectorRule(tool.annotations, serverOverrides[tool.name]);
      if (rule === null) continue;
      const destructive = tool.annotations?.destructive === true;
      declarations.set(
        id,
        declareConnectorTool({ server: server.name, toolName: tool.name, rule, destructive }),
      );
    }
  }
  return declarations;
}
