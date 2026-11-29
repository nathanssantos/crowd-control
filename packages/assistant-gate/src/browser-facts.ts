import {
  type BrowserTarget,
  type CallFacts,
  CLAUDE_IN_CHROME_SERVER as CHROME_SERVER,
  pressesOnlyControlKeys,
} from './declarations.ts';
import type { ToolCall } from './gate.ts';

const PLAYWRIGHT_SERVER = 'playwright';
const PLAYWRIGHT_TAB = 'current';
const MCP_PREFIX = 'mcp__';
const SERVER_SEPARATOR = '__';
const NAVIGATED = 'Navigated to ';
const PAGE_URL = '- Page URL: ';
const CHROME_REF = /^ref_\d+$/u;
const PLAYWRIGHT_REF = /^e\d+$/u;
const ROLE = /^[a-z][a-z-]*$/iu;
const TYPE_ATTRIBUTE = /\btype="([^"]*)"/u;
const BATCH_SEGMENT = /^\[([a-z_]+)\]/u;
const EDITABLE_ROLES: ReadonlySet<string> = new Set(['textbox', 'searchbox', 'combobox']);
const CLICKS: ReadonlySet<string> = new Set([
  'left_click',
  'right_click',
  'double_click',
  'triple_click',
]);
const KEEPS_THE_PAGE: ReadonlySet<string> = new Set([
  'screenshot',
  'scroll',
  'scroll_to',
  'zoom',
  'wait',
  'hover',
  'type',
]);
const SUBMIT_KEYS: ReadonlySet<string> = new Set(['enter', 'return']);

interface TabState {
  url: string | null;
  refs: Map<string, BrowserTarget>;
  focused: BrowserTarget | null;
}

type ServerState = Map<string, TabState>;

export interface BrowserFacts {
  observe(call: ToolCall, response: unknown): void;
  factsFor(call: ToolCall): Pick<CallFacts, 'pageUrl' | 'seen' | 'members'> | null;
}

interface BrowserCall {
  server: string;
  tool: string;
  input: Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function textOfBlocks(blocks: readonly unknown[]): string {
  return blocks
    .map((block) =>
      isRecord(block) && block.type === 'text' && typeof block.text === 'string' ? block.text : '',
    )
    .filter((text) => text.length > 0)
    .join('\n');
}

export function resultText(response: unknown): string {
  if (typeof response === 'string') return response;
  if (Array.isArray(response)) return textOfBlocks(response);
  if (isRecord(response) && Array.isArray(response.content)) return textOfBlocks(response.content);
  return '';
}

function quotedName(text: string): string {
  const first = text.indexOf('"');
  const last = text.lastIndexOf('"');
  return first >= 0 && last > first ? text.slice(first + 1, last) : '';
}

export function parseNavigated(text: string): string | null {
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.startsWith(NAVIGATED)) {
      const url = trimmed.slice(NAVIGATED.length).split(' ')[0] ?? '';
      return url.length > 0 ? url : null;
    }
  }
  return null;
}

function jsonObjectOfLine(line: string): unknown {
  const trimmed = line.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

function availableTabsOf(parsed: unknown): [string, string][] {
  if (!isRecord(parsed) || !Array.isArray(parsed.availableTabs)) return [];
  return parsed.availableTabs.flatMap((tab: unknown): [string, string][] => {
    if (!isRecord(tab) || typeof tab.url !== 'string') return [];
    if (typeof tab.tabId !== 'number' && typeof tab.tabId !== 'string') return [];
    return [[String(tab.tabId), tab.url]];
  });
}

export function parseTabsContext(text: string): Map<string, string> {
  const tabs = new Map<string, string>();
  for (const line of text.split('\n')) {
    for (const [tabId, url] of availableTabsOf(jsonObjectOfLine(line))) tabs.set(tabId, url);
  }
  return tabs;
}

export function parseChromeRefs(text: string): Map<string, BrowserTarget> {
  const refs = new Map<string, BrowserTarget>();
  for (const line of text.split('\n')) {
    const open = line.indexOf('[ref_');
    const close = open < 0 ? -1 : line.indexOf(']', open);
    if (close < 0) continue;
    const ref = line.slice(open + 1, close);
    const head = line.slice(0, open).trim();
    const role = head.split(' ')[0] ?? '';
    if (!CHROME_REF.test(ref) || !ROLE.test(role)) continue;
    const type = TYPE_ATTRIBUTE.exec(line.slice(close + 1))?.[1] ?? null;
    refs.set(ref, { role: role.toLowerCase(), name: quotedName(head), type });
  }
  return refs;
}

export function parseChromeFind(text: string): Map<string, BrowserTarget> {
  const refs = new Map<string, BrowserTarget>();
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    const [ref = '', role = ''] = trimmed.split(' ');
    if (!CHROME_REF.test(ref) || !ROLE.test(role)) continue;
    refs.set(ref, { role: role.toLowerCase(), name: quotedName(trimmed), type: null });
  }
  return refs;
}

export function parsePlaywrightUrl(text: string): string | null {
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.startsWith(PAGE_URL)) {
      const url = trimmed.slice(PAGE_URL.length).trim();
      return url.length > 0 ? url : null;
    }
  }
  return null;
}

export function parsePlaywrightRefs(text: string): Map<string, BrowserTarget> {
  const refs = new Map<string, BrowserTarget>();
  for (const line of text.split('\n')) {
    const open = line.indexOf('[ref=');
    const close = open < 0 ? -1 : line.indexOf(']', open);
    if (close < 0) continue;
    const ref = line.slice(open + '[ref='.length, close);
    let head = line.slice(0, open).trim();
    if (!head.startsWith('- ')) continue;
    head = head.slice(2).trim();
    if (head.startsWith("'")) head = head.slice(1);
    const role = head.split(' ')[0] ?? '';
    if (!PLAYWRIGHT_REF.test(ref) || !ROLE.test(role)) continue;
    refs.set(ref, { role: role.toLowerCase(), name: quotedName(head), type: null });
  }
  return refs;
}

export function batchSegments(text: string): { name: string; text: string }[] {
  const segments: { name: string; text: string }[] = [];
  for (const line of text.split('\n')) {
    const found = BATCH_SEGMENT.exec(line.trim());
    if (found?.[1] !== undefined) {
      segments.push({ name: found[1], text: line.trim().slice(found[0].length).trim() });
      continue;
    }
    const last = segments.at(-1);
    if (last !== undefined) last.text = `${last.text}\n${line}`;
  }
  return segments;
}

function browserCallOf(call: ToolCall): BrowserCall | null {
  if (!call.toolName.startsWith(MCP_PREFIX) || !isRecord(call.input)) return null;
  const rest = call.toolName.slice(MCP_PREFIX.length);
  const split = rest.indexOf(SERVER_SEPARATOR);
  if (split < 0) return null;
  const server = rest.slice(0, split);
  if (server !== CHROME_SERVER && server !== PLAYWRIGHT_SERVER) return null;
  return { server, tool: rest.slice(split + SERVER_SEPARATOR.length), input: call.input };
}

function tabKeyOf(call: BrowserCall): string | null {
  if (call.server === PLAYWRIGHT_SERVER) return PLAYWRIGHT_TAB;
  const { tabId } = call.input;
  return typeof tabId === 'number' || typeof tabId === 'string' ? String(tabId) : null;
}

function freshTab(url: string | null = null): TabState {
  return { url, refs: new Map(), focused: null };
}

function cloneTab(tab: TabState): TabState {
  return { url: tab.url, refs: new Map(tab.refs), focused: tab.focused };
}

function stringOf(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function refOf(tab: TabState, ref: unknown): BrowserTarget | null {
  return typeof ref === 'string' ? (tab.refs.get(ref) ?? null) : null;
}

function isEditable(target: BrowserTarget | null): boolean {
  return target !== null && EDITABLE_ROLES.has(target.role);
}

function pressesSubmit(keys: string): boolean {
  return keys
    .toLowerCase()
    .split(/[\s+]+/u)
    .some((key) => SUBMIT_KEYS.has(key));
}

function forgetPage(tab: TabState): void {
  tab.url = null;
  tab.refs.clear();
  tab.focused = null;
}

interface Click {
  target: BrowserTarget | null;
  keepsUrl: boolean;
}

interface KeyPress {
  keys: string;
  keepsUrl: boolean;
}

interface FoundRefs {
  found: Map<string, BrowserTarget>;
  keepTypes: boolean;
}

function clickOn(tab: TabState, { target, keepsUrl }: Click): void {
  if (isEditable(target)) {
    tab.focused = target;
    return;
  }
  if (keepsUrl) {
    tab.focused = null;
    return;
  }
  forgetPage(tab);
}

function pressKeys(tab: TabState, { keys, keepsUrl }: KeyPress): void {
  if (!pressesOnlyControlKeys(keys)) return;
  if (pressesSubmit(keys) && !keepsUrl) {
    forgetPage(tab);
    return;
  }
  tab.focused = null;
}

function applyChromeInput(tab: TabState, call: BrowserCall): void {
  const { input } = call;
  if (call.tool === 'navigate') {
    forgetPage(tab);
    return;
  }
  if (call.tool !== 'computer') return;
  const action = stringOf(input.action) ?? '';
  if (KEEPS_THE_PAGE.has(action)) return;
  if (CLICKS.has(action)) {
    clickOn(tab, { target: refOf(tab, input.ref), keepsUrl: false });
    return;
  }
  if (action === 'key') {
    pressKeys(tab, { keys: stringOf(input.text) ?? '', keepsUrl: false });
    return;
  }
  forgetPage(tab);
}

function applyPlaywrightInput(tab: TabState, call: BrowserCall): void {
  const { input } = call;
  if (call.tool === 'browser_click')
    clickOn(tab, { target: refOf(tab, input.ref), keepsUrl: true });
  if (call.tool === 'browser_press_key') {
    pressKeys(tab, { keys: stringOf(input.key) ?? '', keepsUrl: true });
  }
  if (call.tool === 'browser_type' && input.submit === true) tab.focused = null;
  if (call.tool === 'browser_tabs' || call.tool === 'browser_navigate_back') forgetPage(tab);
}

function mergeRefs(tab: TabState, { found, keepTypes }: FoundRefs): void {
  for (const [ref, target] of found) {
    const known = tab.refs.get(ref);
    if (known?.role !== target.role) {
      tab.refs.set(ref, target);
      continue;
    }
    tab.refs.set(ref, {
      role: target.role,
      name: target.name.length > 0 ? target.name : known.name,
      type: target.type ?? (keepTypes ? known.type : null),
    });
  }
}

function playwrightTargets(tab: TabState, call: BrowserCall): (BrowserTarget | null)[] {
  const { input } = call;
  switch (call.tool) {
    case 'browser_type':
    case 'browser_click':
    case 'browser_select_option':
    case 'browser_hover':
      return [refOf(tab, input.ref)];
    case 'browser_fill_form':
      return Array.isArray(input.fields)
        ? input.fields.map((field) => (isRecord(field) ? refOf(tab, field.ref) : null))
        : [null];
    case 'browser_press_key':
      return pressesOnlyControlKeys(stringOf(input.key) ?? '') ? [] : [tab.focused];
    default:
      return [];
  }
}

function chromeTargets(tab: TabState, call: BrowserCall): (BrowserTarget | null)[] {
  const { input } = call;
  if (call.tool === 'form_input') return [refOf(tab, input.ref)];
  if (call.tool !== 'computer') return [];
  const action = stringOf(input.action) ?? '';
  if (action === 'type') return [tab.focused];
  if (action === 'key') {
    return pressesOnlyControlKeys(stringOf(input.text) ?? '') ? [] : [tab.focused];
  }
  if (CLICKS.has(action)) return [refOf(tab, input.ref)];
  return [];
}

interface Observation {
  call: BrowserCall;
  text: string;
}

function tabsOf(servers: Map<string, ServerState>, server: string): ServerState {
  let tabs = servers.get(server);
  if (tabs === undefined) {
    tabs = new Map();
    servers.set(server, tabs);
  }
  return tabs;
}

function tabOf(servers: Map<string, ServerState>, call: BrowserCall): TabState | null {
  const key = tabKeyOf(call);
  if (key === null) return null;
  const tabs = tabsOf(servers, call.server);
  let tab = tabs.get(key);
  if (tab === undefined) {
    tab = freshTab();
    tabs.set(key, tab);
  }
  return tab;
}

function observeTabsContext(servers: Map<string, ServerState>, text: string): void {
  const tabs = tabsOf(servers, CHROME_SERVER);
  for (const [key, url] of parseTabsContext(text)) {
    const tab = tabs.get(key);
    if (tab === undefined) tabs.set(key, freshTab(url));
    else if (tab.url !== url) {
      forgetPage(tab);
      tab.url = url;
    }
  }
}

function observeChrome(servers: Map<string, ServerState>, { call, text }: Observation): void {
  if (call.tool === 'tabs_context_mcp') {
    observeTabsContext(servers, text);
    return;
  }
  if (call.tool === 'browser_batch') {
    observeBatch(servers, { call, text });
    return;
  }
  const tab = tabOf(servers, call);
  if (tab === null) return;
  applyChromeInput(tab, call);
  if (call.tool === 'navigate') tab.url = parseNavigated(text);
  if (call.tool === 'read_page') {
    mergeRefs(tab, { found: parseChromeRefs(text), keepTypes: false });
  }
  if (call.tool === 'find') mergeRefs(tab, { found: parseChromeFind(text), keepTypes: true });
}

function observeBatch(servers: Map<string, ServerState>, { call, text }: Observation): void {
  const actions = Array.isArray(call.input.actions) ? call.input.actions : [];
  const segments = batchSegments(text);
  for (const action of actions) {
    if (!isRecord(action) || typeof action.name !== 'string' || !isRecord(action.input)) return;
    const at = segments.findIndex((segment) => segment.name === action.name);
    if (at < 0) return;
    const [segment] = segments.splice(0, at + 1).slice(-1);
    observeChrome(servers, {
      call: { server: CHROME_SERVER, tool: action.name, input: action.input },
      text: segment?.text ?? '',
    });
  }
}

function observePlaywright(servers: Map<string, ServerState>, { call, text }: Observation): void {
  const tab = tabOf(servers, call);
  if (tab === null) return;
  applyPlaywrightInput(tab, call);
  const url = parsePlaywrightUrl(text);
  if (url !== null && url !== tab.url) {
    forgetPage(tab);
    tab.url = url;
  }
  mergeRefs(tab, { found: parsePlaywrightRefs(text), keepTypes: false });
}

type PageFacts = Pick<CallFacts, 'pageUrl' | 'seen' | 'members'>;

function chromeBatchFacts(servers: Map<string, ServerState>, call: BrowserCall): PageFacts {
  const actions = Array.isArray(call.input.actions) ? call.input.actions : [];
  const simulated = new Map<string, TabState>();
  const members = actions.map((action) => {
    if (!isRecord(action) || typeof action.name !== 'string' || !isRecord(action.input)) {
      return { pageUrl: null, field: null, seen: { targets: [null] } } satisfies CallFacts;
    }
    const member: BrowserCall = { server: CHROME_SERVER, tool: action.name, input: action.input };
    const key = tabKeyOf(member) ?? '';
    const known = simulated.get(key) ?? tabsOf(servers, CHROME_SERVER).get(key);
    const tab = known === undefined ? freshTab() : cloneTab(known);
    const facts: CallFacts = {
      pageUrl: tab.url,
      field: null,
      seen: { targets: chromeTargets(tab, member) },
    };
    applyChromeInput(tab, member);
    simulated.set(key, tab);
    return facts;
  });
  return { pageUrl: members[0]?.pageUrl ?? null, seen: { targets: [] }, members };
}

function factsForBrowserCall(servers: Map<string, ServerState>, browser: BrowserCall): PageFacts {
  if (browser.server === CHROME_SERVER && browser.tool === 'browser_batch') {
    return chromeBatchFacts(servers, browser);
  }
  const key = tabKeyOf(browser);
  const tab = (key === null ? undefined : tabsOf(servers, browser.server).get(key)) ?? freshTab();
  const targets =
    browser.server === CHROME_SERVER
      ? chromeTargets(tab, browser)
      : playwrightTargets(tab, browser);
  return { pageUrl: tab.url, seen: { targets } };
}

export function createBrowserFacts(): BrowserFacts {
  const servers = new Map<string, ServerState>();
  return {
    observe(call, response) {
      const browser = browserCallOf(call);
      if (browser === null) return;
      const observation = { call: browser, text: resultText(response) };
      if (browser.server === CHROME_SERVER) observeChrome(servers, observation);
      else observePlaywright(servers, observation);
    },
    factsFor(call) {
      const browser = browserCallOf(call);
      return browser === null ? null : factsForBrowserCall(servers, browser);
    },
  };
}
