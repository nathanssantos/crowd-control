import {
  type AssistantToolInput,
  type AssistantToolName,
  assistantToolId,
  assistantToolInputSchemas,
  type BrowserFieldKind,
  type HandOff,
} from '@crowd-control/protocol';
import { z } from 'zod';
import { canonicalJson } from './digest.ts';

export interface PathFacts {
  insideProjects: boolean;
  secret: boolean;
  secretReadable: boolean;
}

export interface CallFacts {
  pageUrl: string | null;
  field: BrowserFieldKind | null;
  path?: PathFacts | null;
}

export const NO_FACTS: CallFacts = Object.freeze({ pageUrl: null, field: null, path: null });

export interface ClassifyContext {
  facts: CallFacts;
  teamsSending: boolean;
  relaysTheCurrentTurn: (requestText: string) => Promise<boolean>;
  personSaid: (utteranceId: string, quote: string) => boolean;
}

export type Classification =
  | { gateClass: 'free' }
  | { gateClass: 'authorize' }
  | { gateClass: 'screen_only'; handOff: HandOff | null }
  | { gateClass: 'never'; reason?: 'not_from_the_person' | 'secret_file' };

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

const NOT_FROM_THE_PERSON: Classification = { gateClass: 'never', reason: 'not_from_the_person' };
const SECRET_FILE: Classification = { gateClass: 'never', reason: 'secret_file' };

function fileAccess(context: ClassifyContext): Classification {
  const path = context.facts.path ?? null;
  if (path === null) return AUTHORIZE;
  if (path.secret && !(path.secretReadable && path.insideProjects)) return SECRET_FILE;
  return path.insideProjects ? FREE : AUTHORIZE;
}

function quotingThePerson(
  input: { quote: string; utteranceId: string },
  context: ClassifyContext,
): Classification {
  return context.personSaid(input.utteranceId, input.quote) ? AUTHORIZE : NOT_FROM_THE_PERSON;
}

async function relayOrAuthorize(text: string, context: ClassifyContext): Promise<Classification> {
  return (await context.relaysTheCurrentTurn(text)) ? FREE : AUTHORIZE;
}

function quoted(text: string): string {
  return `“${text}”`;
}

export const SETTING_CHANGE_TOOL = assistantToolId('setting_change');
export const SETTING_UNDO_TOOL = assistantToolId('setting_undo');
const FOCUS_TERMINAL_TOOL = assistantToolId('focus_terminal');

const ASSISTANT_TOOL_DECLARATIONS: [string, ToolDeclaration][] = [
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
    classify: ({ request }, context) => relayOrAuthorize(request, context),
    summarize: ({ project, request }) =>
      `Abrir uma sessão nova no projeto ${project} com o pedido ${quoted(request)}`,
  }),
  declare('read_file', {
    classify: (_input, context) => fileAccess(context),
    summarize: ({ path }) => `Ler o arquivo ${path}`,
  }),
  declare('list_folder', {
    classify: (_input, context) => fileAccess(context),
    summarize: ({ path }) => `Listar a pasta ${path}`,
  }),
  declare('search_files', {
    classify: (_input, context) => fileAccess(context),
    summarize: ({ path, name, content }) =>
      `Procurar em ${path}${name === undefined ? '' : ` pelo nome ${quoted(name)}`}${content === undefined ? '' : ` pelo texto ${quoted(content)}`}`,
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
    classify: (input, context) => quotingThePerson(input, context),
    summarize: ({ title, quote }) => `Guardar na memória, como ${quoted(title)}: ${quoted(quote)}`,
  }),
  declare('memory_correct', {
    classify: (input, context) => quotingThePerson(input, context),
    summarize: ({ note, quote }) => `Corrigir a memória ${note} para: ${quoted(quote)}`,
  }),
  declare('memory_remove', {
    classify: 'authorize',
    summarize: ({ note }) => `Apagar a memória ${note}`,
  }),
  declare('memory_undo', {
    classify: 'authorize',
    summarize: () => 'Desfazer a última mudança da memória',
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
];

type BrowserClass = 'free' | 'authorize' | 'typing';

interface ByField {
  field: string;
  values: Readonly<Record<string, BrowserClass>>;
  otherwise: BrowserClass;
}

interface ExternalBrowserTool {
  label: string;
  rule: BrowserClass | ByField;
  textFields?: readonly string[];
}

export const CLAUDE_IN_CHROME_SERVER = 'claude-in-chrome';

export const CLAUDE_IN_CHROME_TOOLS: Readonly<Record<string, ExternalBrowserTool>> = {
  navigate: { label: 'Abrir uma página no Chrome', rule: 'free' },
  read_page: { label: 'Ler a página do Chrome', rule: 'free' },
  get_page_text: { label: 'Ler o texto da página do Chrome', rule: 'free' },
  find: { label: 'Procurar na página do Chrome', rule: 'free' },
  tabs_context_mcp: { label: 'Ver as abas do Chrome', rule: 'free' },
  tabs_create_mcp: { label: 'Abrir uma aba no Chrome', rule: 'free' },
  read_console_messages: { label: 'Ler o console da página', rule: 'free' },
  read_network_requests: { label: 'Ler as requisições da página', rule: 'free' },
  resize_window: { label: 'Mudar o tamanho da janela do Chrome', rule: 'free' },
  list_connected_browsers: { label: 'Listar os navegadores conectados', rule: 'free' },
  select_browser: { label: 'Escolher o navegador', rule: 'free' },
  switch_browser: { label: 'Trocar de navegador', rule: 'free' },
  tabs_close_mcp: { label: 'Fechar uma aba do Chrome', rule: 'authorize' },
  javascript_tool: { label: 'Rodar um script na página do Chrome', rule: 'authorize' },
  file_upload: { label: 'Enviar um arquivo pelo Chrome', rule: 'authorize' },
  upload_image: { label: 'Enviar uma imagem pelo Chrome', rule: 'authorize' },
  gif_creator: { label: 'Gravar a tela do Chrome', rule: 'authorize' },
  browser_batch: { label: 'Fazer várias ações no Chrome', rule: 'authorize' },
  form_input: { label: 'Preencher um campo no Chrome', rule: 'typing', textFields: ['value'] },
  computer: {
    label: 'Agir na página do Chrome',
    rule: {
      field: 'action',
      values: { screenshot: 'free', scroll: 'free', scroll_to: 'free', zoom: 'free', wait: 'free' },
      otherwise: 'authorize',
    },
    textFields: ['text'],
  },
};

const SUMMARY_DETAIL_CHARS = 160;
const externalInput = z.record(z.string(), z.json());

function browserClassOf(rule: ExternalBrowserTool['rule'], input: Record<string, unknown>) {
  if (typeof rule === 'string') return rule;
  const value = input[rule.field];
  return typeof value === 'string' && Object.hasOwn(rule.values, value)
    ? (rule.values[value] ?? rule.otherwise)
    : rule.otherwise;
}

function typedTexts(tool: ExternalBrowserTool, input: Record<string, unknown>): string {
  return (tool.textFields ?? [])
    .map((field) => input[field])
    .filter((value) => typeof value === 'string')
    .join(' ');
}

function declareExternal(
  server: string,
  toolName: string,
  tool: ExternalBrowserTool,
): [string, ToolDeclaration] {
  const declaration: ToolDeclaration = {
    parse: (raw) => {
      const parsed = externalInput.safeParse(raw);
      return parsed.success ? parsed.data : null;
    },
    classify: (input, context) => {
      const browserClass = browserClassOf(tool.rule, input);
      if (browserClass === 'free') return FREE;
      const text = typedTexts(tool, input);
      return text.length > 0 || browserClass === 'typing'
        ? typing(text, context)
        : browserAction(context);
    },
    summarize: (input) => `${tool.label}: ${canonicalJson(input).slice(0, SUMMARY_DETAIL_CHARS)}`,
    shrinkableLists: [],
    availability: 'always',
  };
  return [`mcp__${server}__${toolName}`, Object.freeze(declaration)];
}

const TOOL_SEARCH = 'ToolSearch';

const TOOL_SEARCH_DECLARATION: ToolDeclaration = Object.freeze({
  parse: (raw: unknown) => {
    const parsed = externalInput.safeParse(raw);
    return parsed.success ? parsed.data : null;
  },
  classify: () => FREE,
  summarize: () => 'Procurar uma ferramenta',
  shrinkableLists: [],
  availability: 'always' as const,
});

export const TOOL_DECLARATIONS: ReadonlyMap<string, ToolDeclaration> = new Map([
  [TOOL_SEARCH, TOOL_SEARCH_DECLARATION],
  ...ASSISTANT_TOOL_DECLARATIONS,
  ...Object.entries(CLAUDE_IN_CHROME_TOOLS).map(([toolName, tool]) =>
    declareExternal(CLAUDE_IN_CHROME_SERVER, toolName, tool),
  ),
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

export type ConnectorOverride = Classification['gateClass'] | TypedTextOverride;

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
  browser_click: 'authorize',
  browser_select_option: 'authorize',
  browser_file_upload: 'authorize',
  browser_press_key: 'authorize',
  browser_handle_dialog: 'authorize',
  browser_drag: 'authorize',
  browser_drop: 'authorize',
  browser_evaluate: 'authorize',
  browser_run_code: 'authorize',
  browser_run_code_unsafe: 'authorize',
  browser_install: 'authorize',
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

function connectorClass(
  annotations: ConnectorToolAnnotations | undefined,
  override: ConnectorOverride | undefined,
): ConnectorClassify | null {
  if (typeof override === 'object') {
    return (input, context) =>
      typing(override.typing.flatMap((field) => textsIn(input[field])).join(' '), context);
  }
  if (override === 'screen_only') return () => ({ gateClass: 'screen_only', handOff: null });
  if (override !== undefined) return () => ({ gateClass: override });
  if (annotations === undefined) return null;
  const fixed =
    annotations.readOnly === true && annotations.destructive !== true ? FREE : AUTHORIZE;
  return () => fixed;
}

function declareConnectorTool(
  server: string,
  toolName: string,
  classify: ConnectorClassify,
  destructive: boolean,
): ToolDeclaration {
  const warning = destructive ? 'Ação destrutiva. ' : '';
  return Object.freeze({
    parse: (raw: unknown) => {
      const parsed = externalInput.safeParse(raw);
      return parsed.success ? parsed.data : null;
    },
    classify,
    summarize: (input: Record<string, unknown>) =>
      `${warning}${server}, ${toolName}: ${canonicalJson(input).slice(0, SUMMARY_DETAIL_CHARS)}`,
    shrinkableLists: [],
    availability: 'always' as const,
  });
}

export function connectorDeclarations(
  allowed: readonly string[],
  servers: readonly ConnectorServer[],
  overrides: ConnectorOverrides,
): Map<string, ToolDeclaration> {
  const declarations = new Map<string, ToolDeclaration>();
  for (const server of servers) {
    if (!allowed.includes(server.name)) continue;
    const serverOverrides = overrides[server.name] ?? {};
    for (const tool of server.tools ?? []) {
      if (!tool.name) continue;
      const id = mcpToolId(server.name, tool.name);
      if (TOOL_DECLARATIONS.has(id)) continue;
      const classification = connectorClass(tool.annotations, serverOverrides[tool.name]);
      if (classification === null) continue;
      const destructive = tool.annotations?.destructive === true;
      declarations.set(
        id,
        declareConnectorTool(server.name, tool.name, classification, destructive),
      );
    }
  }
  return declarations;
}
