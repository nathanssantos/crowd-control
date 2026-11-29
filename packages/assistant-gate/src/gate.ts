import {
  type AssistantAutonomy,
  type AssistantGateEvent,
  type AssistantSettingKey,
  type CheckerDecision,
  type GateClass,
  type HeldClass,
  type GateRefusalReason,
  type HandOff,
  ITEM_CEILING_MS,
  ITEM_LIFE_MS,
  type JudgeVerdict,
  type ProposalItem,
  type RelayAnswer,
  ROOT_ASSISTANT_ID,
  type SettingChange,
  type UserUtterance,
  userUtteranceSchema,
} from '@crowd-control/protocol';
import {
  type CallFacts,
  type Classification,
  type ClassifyContext,
  CONNECTOR_OVERRIDES,
  type ConnectorOverrides,
  type ConnectorServer,
  connectorDeclarations,
  NO_FACTS,
  type SensitiveKind,
  type SensitiveTyping,
  SETTING_CHANGE_TOOL,
  SETTING_UNDO_TOOL,
  TOOL_DECLARATIONS,
  type ToolDeclaration,
} from './declarations.ts';
import { callDigest, deepFreeze } from './digest.ts';
import { answerLanguageOf, type SpeechLanguage } from './language.ts';
import { spokenName, spokenText } from './spoken.ts';
import { narrows } from './narrowing.ts';
import {
  isSettingKey,
  isValidSettingValue,
  settingClassOf,
  settingRangeSentence,
  settingSpoken,
  settingSummary,
} from './settings.ts';

export interface ToolCall {
  toolName: string;
  input: unknown;
}

export type ScreenOutcome =
  | { verdict: 'run'; gateClass: GateClass; itemId: string | null }
  | { verdict: 'held'; item: ProposalItem }
  | { verdict: 'refused'; reason: GateRefusalReason; detail?: string }
  | { verdict: 'hand_off'; handOff: HandOff };

export interface JudgeItem {
  id: string;
  toolName: string;
  summary: string;
  payload: Readonly<Record<string, unknown>>;
}

export interface Judge {
  decide(items: readonly JudgeItem[], utterance: UserUtterance): Promise<readonly JudgeVerdict[]>;
}

export interface PersonWords {
  id: string;
  source: 'microphone' | 'typed';
  text: string;
  at: string;
}

export interface CheckedCall {
  toolName: string;
  payload: Readonly<Record<string, unknown>>;
  summary: string;
  facts: CallFacts;
}

export interface DoneAction {
  toolName: string;
  summary: string;
  at: string;
}

export interface CheckRequest {
  call: CheckedCall;
  said: readonly PersonWords[];
  done: readonly DoneAction[];
  now: string;
}

export interface Checker {
  check(request: CheckRequest): Promise<CheckerDecision>;
}

export interface RelayCheck {
  isFaithfulRelay(utterance: UserUtterance, requestText: string): Promise<RelayAnswer>;
}

export interface SettingsReader {
  read(key: AssistantSettingKey): unknown;
}

export interface AnswerOutcome {
  refusal: GateRefusalReason | null;
  approved: ProposalItem[];
  denied: string[];
  reproposed: ProposalItem[];
  unclear: string[];
}

export interface AssistantGate {
  availableTools(): string[];
  startTurn(utterance: UserUtterance | null, typed?: string | null): void;
  screen(call: ToolCall, facts?: CallFacts): Promise<ScreenOutcome>;
  setConnectorTools(allowed: readonly string[], servers: readonly ConnectorServer[]): void;
  markShown(itemIds: readonly string[], shownAt: string): void;
  markReadOut(itemIds: readonly string[], endedAt: string): void;
  answer(utterance: UserUtterance): Promise<AnswerOutcome>;
  items(): ProposalItem[];
  presentedItems(): ProposalItem[];
  sweep(): void;
}

export interface AssistantGateDependencies {
  judge: Judge;
  relay: RelayCheck;
  checker: Checker;
  settings: SettingsReader;
  record: (event: AssistantGateEvent) => void;
  now: () => Date;
  newId: () => string;
  connectorOverrides?: ConnectorOverrides;
  protect?: (values: readonly string[]) => void;
}

interface UndoEntry {
  change: SettingChange;
}

interface HeldCall {
  toolName: string;
  payload: Record<string, unknown>;
  gateClass: HeldClass;
  summary: string;
  spoken: string;
  setting: SettingChange | null;
  undoOf: UndoEntry | null;
  covered?: readonly string[];
}

const OPEN_STATES: ReadonlySet<ProposalItem['state']> = new Set([
  'proposed',
  'shown',
  'read_out',
  'approved',
]);

const PRESENTABLE_STATES: ReadonlySet<ProposalItem['state']> = new Set([
  'proposed',
  'shown',
  'read_out',
]);

const UTTERANCES_KEPT = 20;
const BRAIN_TEXT_FIELDS: ReadonlySet<string> = new Set(['action_summary']);
export const CONVERSATION_WINDOW_MS = 1000 * 60 * 10; // 10 min
export const COVERED_VALUE = '••••••';

const SENSITIVE_SPOKEN: Readonly<Record<SensitiveKind, string>> = {
  password: 'a senha',
  one_time_code: 'o código',
  payment: 'o dado de pagamento',
  card_number: 'um número de cartão',
  secret_value: 'um segredo',
  project_secret: 'um segredo de projeto',
};

function coverValue(value: unknown, values: readonly string[]): unknown {
  if (typeof value === 'string') {
    return values.reduce((text, secret) => text.split(secret).join(COVERED_VALUE), value);
  }
  if (Array.isArray(value)) return value.map((inner) => coverValue(inner, values));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([field, inner]) => [field, coverValue(inner, values)]),
  );
}

const SENSITIVE_SPOKEN_ENGLISH: Readonly<Record<SensitiveKind, string>> = {
  password: 'the password',
  one_time_code: 'the code',
  payment: 'the payment data',
  card_number: 'a card number',
  secret_value: 'a secret',
  project_secret: 'a project secret',
};

function sensitiveSpoken(sensitive: SensitiveTyping, language: SpeechLanguage): string {
  const [secret] = sensitive.secrets ?? [];
  if (language === 'en') {
    const what =
      secret === undefined
        ? `Type ${SENSITIVE_SPOKEN_ENGLISH[sensitive.kind]}`
        : `Type the secret ${spokenName(secret.key, 'en')} of the project ${spokenName(secret.project, 'en')}`;
    return sensitive.field === null
      ? what
      : `${what} in the field ${spokenText(sensitive.field, 'en')}`;
  }
  const what =
    secret === undefined
      ? `Digitar ${SENSITIVE_SPOKEN[sensitive.kind]}`
      : `Digitar o segredo ${spokenName(secret.key)} do projeto ${spokenName(secret.project)}`;
  return sensitive.field === null ? what : `${what} no campo ${spokenText(sensitive.field)}`;
}
const NOT_A_LETTER_OR_DIGIT = /[^\p{L}\p{N}]+/gu;
const MARKS = /\p{M}/gu;

export function folded(text: string): string {
  return text
    .normalize('NFD')
    .replace(MARKS, '')
    .toLowerCase()
    .replace(NOT_A_LETTER_OR_DIGIT, ' ')
    .trim();
}

function refusedAnswer(reason: GateRefusalReason): AnswerOutcome {
  return { refusal: reason, approved: [], denied: [], reproposed: [], unclear: [] };
}

export function withoutBrainText(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutBrainText);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([field]) => !BRAIN_TEXT_FIELDS.has(field))
      .map(([field, inner]) => [field, withoutBrainText(inner)]),
  );
}

const HELD_STRICTNESS: Readonly<Record<HeldClass, number>> = { authorize: 0, screen_only: 1 };

function stricterHeld(first: HeldClass, second: HeldClass): HeldClass {
  return HELD_STRICTNESS[second] > HELD_STRICTNESS[first] ? second : first;
}

function heldClassOf(classification: Classification): HeldClass | null {
  if (classification.gateClass === 'never') return null;
  if (classification.gateClass === 'authorize' && classification.sensitive !== undefined) {
    return null;
  }
  return classification.gateClass === 'screen_only' ? 'screen_only' : 'authorize';
}

function at(timestamp: string): number {
  return Date.parse(timestamp);
}

function answerWindowEnd(item: ProposalItem, presentedAt: string | null): number {
  if (presentedAt === null) return Number.NEGATIVE_INFINITY;
  return Math.min(at(presentedAt) + ITEM_LIFE_MS, at(item.ceilingAt));
}

function lifeEnd(item: ProposalItem): string {
  const presented = [item.shownAt, item.readOutEndedAt].filter((moment) => moment !== null);
  if (presented.length === 0) return item.ceilingAt;
  const latest = Math.max(...presented.map((moment) => answerWindowEnd(item, moment)));
  return new Date(latest).toISOString();
}

export function createAssistantGate(dependencies: AssistantGateDependencies): AssistantGate {
  const { judge, relay, checker, settings, record, now, newId } = dependencies;
  const items = new Map<string, ProposalItem>();
  const coveredValues = new Map<string, readonly string[]>();
  const done: DoneAction[] = [];
  const undoTargets = new Map<string, UndoEntry>();
  let undoStack: UndoEntry[] = [];
  const connectorOverrides = dependencies.connectorOverrides ?? CONNECTOR_OVERRIDES;
  let connectorTools = new Map<string, ToolDeclaration>();

  function declarationOf(toolName: string): ToolDeclaration | undefined {
    return TOOL_DECLARATIONS.get(toolName) ?? connectorTools.get(toolName);
  }
  let currentTurn: { utterance: UserUtterance | null } = { utterance: null };
  const heard: UserUtterance[] = [];
  const said: PersonWords[] = [];
  let typedTurns = 0;

  function keepSaid(words: PersonWords): void {
    said.push(words);
    if (said.length > UTTERANCES_KEPT) said.shift();
  }

  function speechLanguage(): SpeechLanguage {
    return answerLanguageOf(settings.read('answerLanguage'), settings.read('voice'));
  }

  function autonomy(): AssistantAutonomy {
    return settings.read('autonomy') === 'auto' ? 'auto' : 'manual';
  }

  function teamsSending(): boolean {
    return settings.read('teamsSending') === true;
  }

  function isAvailable(declaration: ToolDeclaration): boolean {
    return declaration.availability === 'always' || teamsSending();
  }

  function refuse(
    reason: GateRefusalReason,
    detail: { toolName?: string; itemId?: string; utteranceId?: string },
  ): void {
    record({
      type: 'assistant.gate.refused',
      payload: {
        toolName: detail.toolName ?? null,
        reason,
        itemId: detail.itemId ?? null,
        utteranceId: detail.utteranceId ?? null,
      },
    });
  }

  function refusedCall(
    toolName: string,
    reason: GateRefusalReason,
    detail?: string,
  ): ScreenOutcome {
    refuse(reason, { toolName });
    return detail === undefined
      ? { verdict: 'refused', reason }
      : { verdict: 'refused', reason, detail };
  }

  function replace(item: ProposalItem, changes: Partial<ProposalItem>): ProposalItem {
    const next = deepFreeze({ ...item, ...changes });
    items.set(item.id, next);
    return next;
  }

  function sweep(): void {
    const moment = now().getTime();
    for (const item of items.values()) {
      if (OPEN_STATES.has(item.state) && at(item.expiresAt) <= moment) {
        replace(item, { state: 'expired' });
        record({ type: 'assistant.gate.expired', payload: { itemId: item.id } });
      }
    }
  }

  function propose(held: HeldCall, replaces: ProposalItem | null): ProposalItem {
    const proposedAt = now();
    const ceilingAt = new Date(proposedAt.getTime() + ITEM_CEILING_MS).toISOString();
    const item = deepFreeze<ProposalItem>({
      id: newId(),
      assistantId: ROOT_ASSISTANT_ID,
      toolName: held.toolName,
      gateClass: held.gateClass,
      payload: structuredClone(held.payload) as ProposalItem['payload'],
      payloadDigest: callDigest(held.toolName, held.payload),
      summary: held.summary,
      spoken: held.spoken,
      state: 'proposed',
      proposedAt: proposedAt.toISOString(),
      shownAt: null,
      readOutEndedAt: null,
      expiresAt: replaces?.expiresAt ?? ceilingAt,
      ceilingAt: replaces?.ceilingAt ?? ceilingAt,
      replaces: replaces?.id ?? null,
      setting: held.setting,
      undo: held.undoOf !== null,
      ...(held.covered === undefined ? {} : { sensitive: true }),
    });
    items.set(item.id, item);
    if (held.undoOf) undoTargets.set(item.id, held.undoOf);
    if (held.covered !== undefined) coveredValues.set(item.id, held.covered);
    record({ type: 'assistant.gate.proposed', payload: { item: presented(item) } });
    return item;
  }

  function presented(item: ProposalItem): ProposalItem {
    const covered = coveredValues.get(item.id);
    if (covered === undefined) return item;
    return { ...item, payload: coverValue(item.payload, covered) as ProposalItem['payload'] };
  }

  function summaryForTheChecker(toolName: string, payload: unknown, covered: readonly string[]) {
    const plain = coverValue(withoutBrainText(payload), covered) as Record<string, unknown>;
    return declarationOf(toolName)?.summarize(plain) ?? toolName;
  }

  function keepDone(toolName: string, payload: unknown, covered: readonly string[]): void {
    done.push({
      toolName,
      summary: summaryForTheChecker(toolName, payload, covered),
      at: now().toISOString(),
    });
    const oldest = now().getTime() - CONVERSATION_WINDOW_MS;
    while (done.length > 0 && at(done[0]?.at ?? '') < oldest) done.shift();
  }

  function execute(item: ProposalItem): ScreenOutcome {
    replace(item, { state: 'executed' });
    settle(item.id, item.setting);
    keepDone(item.toolName, item.payload, coveredValues.get(item.id) ?? []);
    record({
      type: 'assistant.gate.executed',
      payload: {
        itemId: item.id,
        toolName: item.toolName,
        gateClass: item.gateClass,
        payloadDigest: item.payloadDigest,
        summary: item.summary,
        setting: item.setting,
      },
    });
    return { verdict: 'run', gateClass: item.gateClass, itemId: item.id };
  }

  function settle(itemId: string, setting: SettingChange | null): void {
    const undone = undoTargets.get(itemId);
    if (undone) {
      undoStack = undoStack.filter((entry) => entry !== undone);
      return;
    }
    if (setting) undoStack.push({ change: setting });
  }

  function runFree(
    toolName: string,
    payload: unknown,
    summary: string,
    setting: SettingChange | null,
  ): ScreenOutcome {
    if (setting) undoStack.push({ change: setting });
    record({
      type: 'assistant.gate.executed',
      payload: {
        itemId: null,
        toolName,
        gateClass: 'free',
        payloadDigest: callDigest(toolName, payload),
        summary,
        setting,
      },
    });
    return { verdict: 'run', gateClass: 'free', itemId: null };
  }

  function holdOrRun(held: HeldCall, runsWhenApproved: boolean): ScreenOutcome {
    const open = openItemFor(held);
    if (open?.state === 'approved' && runsWhenApproved) return execute(open);
    return { verdict: 'held', item: open ?? propose(held, null) };
  }

  async function screenSettingChange(
    payload: Record<string, unknown>,
    declaration: ToolDeclaration,
    facts: CallFacts,
  ): Promise<ScreenOutcome> {
    const key = payload.key as string;
    if (!isSettingKey(key)) return refusedCall(SETTING_CHANGE_TOOL, 'unknown_setting');
    if (!isValidSettingValue(key, payload.value)) {
      return refusedCall(SETTING_CHANGE_TOOL, 'invalid_input', settingRangeSentence(key));
    }
    const setting = settingChange(key, payload.value);
    const settingClass = settingClassOf(key, setting.before, setting.after);
    if (settingClass === 'free') {
      return runFree(
        SETTING_CHANGE_TOOL,
        payload,
        settingSummary(key, setting.before, setting.after),
        setting,
      );
    }
    const held = settingCall(setting, null);
    if (settingClass === 'checked' && autonomy() === 'auto') {
      return screenChecked(held, declaration, facts);
    }
    return holdOrRun(held, true);
  }

  function screenSettingUndo(): ScreenOutcome {
    const last = undoStack.at(-1);
    if (!last) return refusedCall(SETTING_UNDO_TOOL, 'nothing_to_undo');
    const key = last.change.key as AssistantSettingKey;
    return holdOrRun(settingCall(settingChange(key, last.change.before), last), false);
  }

  function settingChange(key: AssistantSettingKey, after: unknown): SettingChange {
    return deepFreeze({
      key,
      before: structuredClone(settings.read(key) ?? null) as SettingChange['before'],
      after: structuredClone(after) as SettingChange['after'],
    });
  }

  function settingCall(setting: SettingChange, undoOf: UndoEntry | null): HeldCall {
    const key = setting.key as AssistantSettingKey;
    return {
      toolName: SETTING_CHANGE_TOOL,
      payload: { key, value: setting.after },
      gateClass: 'authorize',
      summary: settingSummary(key, setting.before, setting.after),
      spoken: settingSpoken(key, setting.after, speechLanguage()),
      setting,
      undoOf,
    };
  }

  function classifyContext(facts: CallFacts): ClassifyContext {
    return {
      facts,
      teamsSending: teamsSending(),
      autonomy: autonomy(),
      relaysTheCurrentTurn: async (requestText) => {
        const turn = currentTurn;
        const { utterance } = turn;
        if (utterance?.source !== 'microphone' || utterance.overlapsAssistantSpeech) return false;
        const answer = await relay.isFaithfulRelay(utterance, requestText);
        return answer === 'yes' && turn === currentTurn;
      },
      personSaid: (utteranceId, quote) => {
        const said = heard.find((utterance) => utterance.id === utteranceId);
        const wanted = folded(quote);
        return said !== undefined && wanted.length > 0 && folded(said.text).includes(wanted);
      },
    };
  }

  async function screen(call: ToolCall, facts: CallFacts = NO_FACTS): Promise<ScreenOutcome> {
    sweep();
    const { toolName } = call;
    const declaration = declarationOf(toolName);
    if (!declaration) return refusedCall(toolName, 'unknown_tool');
    if (!isAvailable(declaration)) return refusedCall(toolName, 'tool_unavailable');
    const payload = declaration.parse(call.input);
    if (!payload) return refusedCall(toolName, 'invalid_input');
    if (toolName === SETTING_CHANGE_TOOL) return screenSettingChange(payload, declaration, facts);
    if (toolName === SETTING_UNDO_TOOL) return screenSettingUndo();
    const classification = await declaration.classify(payload, classifyContext(facts));
    if (classification.gateClass === 'free') {
      return runFree(toolName, payload, declaration.summarize(payload), null);
    }
    if (classification.gateClass === 'never') {
      return refusedCall(toolName, classification.reason ?? 'never');
    }
    if (classification.gateClass === 'screen_only' && classification.handOff) {
      record({
        type: 'assistant.gate.handed_off',
        payload: { toolName, handOff: classification.handOff },
      });
      return { verdict: 'hand_off', handOff: classification.handOff };
    }
    const sensitive =
      classification.gateClass === 'authorize' ? classification.sensitive : undefined;
    const held: HeldCall = {
      toolName,
      payload,
      gateClass: classification.gateClass === 'screen_only' ? 'screen_only' : 'authorize',
      summary: declaration.summarize(payload),
      spoken: declaration.speak(payload, speechLanguage()),
      setting: null,
      undoOf: null,
    };
    if (classification.gateClass === 'checked') return screenChecked(held, declaration, facts);
    if (sensitive === undefined) return holdOrRun(held, true);
    const covered = sensitive.kind === 'project_secret' ? [] : sensitive.values;
    dependencies.protect?.(covered);
    return holdOrRun(
      {
        ...held,
        summary: declaration.summarize(coverValue(payload, covered) as typeof payload),
        spoken: sensitiveSpoken(sensitive, speechLanguage()),
        covered,
      },
      true,
    );
  }

  function inTheConversation<T extends { at: string }>(entries: readonly T[]): T[] {
    const oldest = now().getTime() - CONVERSATION_WINDOW_MS;
    return entries.filter((entry) => at(entry.at) >= oldest);
  }

  function openItemFor(held: HeldCall): ProposalItem | undefined {
    const digest = callDigest(held.toolName, held.payload);
    const moment = now().getTime();
    return [...items.values()].find(
      (item) =>
        item.payloadDigest === digest &&
        item.gateClass === held.gateClass &&
        OPEN_STATES.has(item.state) &&
        at(item.expiresAt) > moment,
    );
  }

  async function checkerDecision(
    held: HeldCall,
    declaration: ToolDeclaration,
    facts: CallFacts,
  ): Promise<CheckerDecision> {
    const payload = withoutBrainText(held.payload) as Record<string, unknown>;
    try {
      const decision = await checker.check({
        call: {
          toolName: held.toolName,
          payload,
          summary: held.setting === null ? declaration.summarize(payload) : held.summary,
          facts,
        },
        said: inTheConversation(said),
        done: inTheConversation(done),
        now: now().toISOString(),
      });
      return decision === 'allow' ? 'allow' : 'ask';
    } catch {
      return 'ask';
    }
  }

  async function screenChecked(
    held: HeldCall,
    declaration: ToolDeclaration,
    facts: CallFacts,
  ): Promise<ScreenOutcome> {
    if (openItemFor(held) !== undefined) return holdOrRun(held, true);
    const decision = await checkerDecision(held, declaration, facts);
    const payloadDigest = callDigest(held.toolName, held.payload);
    if (decision === 'ask') {
      const outcome = holdOrRun(held, true);
      record({
        type: 'assistant.gate.checked',
        payload: {
          toolName: held.toolName,
          payloadDigest,
          summary: held.summary,
          decision,
          heldItemId: outcome.verdict === 'held' ? outcome.item.id : null,
        },
      });
      return outcome;
    }
    record({
      type: 'assistant.gate.checked',
      payload: {
        toolName: held.toolName,
        payloadDigest,
        summary: held.summary,
        decision,
        heldItemId: null,
      },
    });
    keepDone(held.toolName, held.payload, []);
    if (held.setting) undoStack.push({ change: held.setting });
    record({
      type: 'assistant.gate.executed',
      payload: {
        itemId: null,
        toolName: held.toolName,
        gateClass: 'checked',
        payloadDigest,
        summary: held.summary,
        setting: held.setting,
      },
    });
    return { verdict: 'run', gateClass: 'checked', itemId: null };
  }

  function present(
    itemIds: readonly string[],
    changes: (item: ProposalItem) => Partial<ProposalItem>,
  ): string[] {
    sweep();
    return itemIds.flatMap((itemId) => {
      const item = items.get(itemId);
      if (!item || !PRESENTABLE_STATES.has(item.state)) return [];
      const presented = { ...item, ...changes(item) };
      replace(item, { ...changes(item), expiresAt: lifeEnd(presented) });
      return [itemId];
    });
  }

  function markShown(itemIds: readonly string[], shownAt: string): void {
    const shown = present(itemIds, (item) => ({
      state: item.state === 'read_out' ? 'read_out' : 'shown',
      shownAt,
    }));
    if (shown.length > 0) {
      record({ type: 'assistant.gate.shown', payload: { itemIds: shown, shownAt } });
    }
  }

  function markReadOut(itemIds: readonly string[], endedAt: string): void {
    const read = present(itemIds, () => ({ state: 'read_out', readOutEndedAt: endedAt }));
    if (read.length > 0) {
      record({ type: 'assistant.gate.read_out', payload: { itemIds: read, endedAt } });
    }
  }

  function decide(
    item: ProposalItem,
    decision: 'approved' | 'denied' | 'altered',
    utterance: UserUtterance,
    replacement: ProposalItem | null,
  ): ProposalItem {
    const decided = replace(item, { state: decision });
    record({
      type: 'assistant.gate.decided',
      payload: {
        itemId: item.id,
        decision,
        utteranceId: utterance.id,
        source: utterance.source,
        replacementItemId: replacement?.id ?? null,
      },
    });
    return decided;
  }

  function clickRefusal(
    item: ProposalItem | undefined,
    capturedAt: number,
  ): GateRefusalReason | null {
    if (!item) return 'unknown_item';
    if (item.state === 'expired') return 'expired';
    if (!PRESENTABLE_STATES.has(item.state)) return 'already_used';
    if (item.shownAt === null || capturedAt <= at(item.shownAt)) return 'before_shown';
    if (answerWindowEnd(item, item.shownAt) <= capturedAt) return 'expired';
    return null;
  }

  function answerByClick(utterance: Extract<UserUtterance, { source: 'click' }>): AnswerOutcome {
    const item = items.get(utterance.itemId);
    const reason = clickRefusal(item, at(utterance.capturedAt));
    if (reason !== null || !item) {
      refuse(reason ?? 'unknown_item', { itemId: utterance.itemId, utteranceId: utterance.id });
      return refusedAnswer(reason ?? 'unknown_item');
    }
    const approved = utterance.decision === 'approve';
    const decided = decide(item, approved ? 'approved' : 'denied', utterance, null);
    return {
      refusal: null,
      approved: approved ? [decided] : [],
      denied: approved ? [] : [item.id],
      reproposed: [],
      unclear: [],
    };
  }

  function voiceRefusal(capturedAt: number): GateRefusalReason {
    const readOut = [...items.values()].filter((item) => item.readOutEndedAt !== null);
    const waiting = readOut.filter((item) => item.state === 'read_out');
    const voiceEnd = (item: ProposalItem) => answerWindowEnd(item, item.readOutEndedAt);
    if (waiting.some((item) => item.gateClass === 'authorize' && voiceEnd(item) > capturedAt)) {
      return 'before_read_out';
    }
    if (readOut.some((item) => item.state === 'expired' || voiceEnd(item) <= capturedAt)) {
      return 'expired';
    }
    if (waiting.length > 0) return 'voice_on_screen_only';
    return 'not_awaiting';
  }

  async function applyVerdict(
    item: ProposalItem,
    verdict: JudgeVerdict,
    utterance: UserUtterance,
    outcome: AnswerOutcome,
  ): Promise<void> {
    if (verdict.verdict === 'approve') {
      outcome.approved.push(decide(item, 'approved', utterance, null));
      return;
    }
    if (verdict.verdict === 'deny') {
      decide(item, 'denied', utterance, null);
      outcome.denied.push(item.id);
      return;
    }
    const declaration = declarationOf(item.toolName);
    const altered = verdict.verdict === 'alter' ? declaration?.parse(verdict.payload) : null;
    if (!declaration || !altered || item.setting || coveredValues.has(item.id)) {
      outcome.unclear.push(item.id);
      return;
    }
    const reclassified = heldClassOf(
      await declaration.classify(altered, classifyContext(NO_FACTS)),
    );
    if (reclassified === null) {
      outcome.unclear.push(item.id);
      return;
    }
    const gateClass = stricterHeld(item.gateClass, reclassified);
    const held: HeldCall = {
      toolName: item.toolName,
      payload: altered,
      gateClass,
      summary: declaration.summarize(altered),
      spoken: declaration.speak(altered, speechLanguage()),
      setting: null,
      undoOf: null,
    };
    if (
      gateClass === item.gateClass &&
      narrows({
        original: item.payload,
        altered,
        shrinkableLists: declaration.shrinkableLists,
      })
    ) {
      const narrowed = propose(held, item);
      decide(item, 'altered', utterance, narrowed);
      outcome.approved.push(decide(narrowed, 'approved', utterance, null));
      return;
    }
    const fresh = propose(held, null);
    decide(item, 'altered', utterance, fresh);
    outcome.reproposed.push(fresh);
  }

  async function answerByVoice(
    utterance: Extract<UserUtterance, { source: 'microphone' }>,
  ): Promise<AnswerOutcome> {
    const capturedAt = at(utterance.capturedAt);
    if (utterance.overlapsAssistantSpeech) {
      refuse('own_voice', { utteranceId: utterance.id });
      return refusedAnswer('own_voice');
    }
    const candidates = [...items.values()].filter(
      (item) =>
        item.state === 'read_out' &&
        item.gateClass === 'authorize' &&
        answerWindowEnd(item, item.readOutEndedAt) > capturedAt &&
        capturedAt > at(item.readOutEndedAt ?? item.expiresAt),
    );
    if (candidates.length === 0) {
      const reason = voiceRefusal(capturedAt);
      refuse(reason, { utteranceId: utterance.id });
      return refusedAnswer(reason);
    }
    const verdicts = await judge.decide(
      candidates.map(presented).map(({ id, toolName, summary, payload }) => ({
        id,
        toolName,
        summary,
        payload,
      })),
      utterance,
    );
    const outcome: AnswerOutcome = {
      refusal: null,
      approved: [],
      denied: [],
      reproposed: [],
      unclear: [],
    };
    const judged = new Set<string>();
    for (const verdict of verdicts) {
      const item = items.get(verdict.itemId);
      const isCandidate = candidates.some((candidate) => candidate.id === verdict.itemId);
      if (!item || !isCandidate || judged.has(item.id) || item.state !== 'read_out') {
        const reason = item?.gateClass === 'screen_only' ? 'voice_on_screen_only' : 'unknown_item';
        refuse(reason, { itemId: verdict.itemId, utteranceId: utterance.id });
        continue;
      }
      judged.add(item.id);
      await applyVerdict(item, verdict, utterance, outcome);
    }
    for (const candidate of candidates) {
      if (!judged.has(candidate.id)) outcome.unclear.push(candidate.id);
    }
    if (outcome.unclear.length > 0) {
      record({
        type: 'assistant.gate.unclear',
        payload: { itemIds: outcome.unclear, utteranceId: utterance.id },
      });
    }
    return outcome;
  }

  async function answer(raw: UserUtterance): Promise<AnswerOutcome> {
    sweep();
    const utterance = userUtteranceSchema.parse(raw);
    return utterance.source === 'click' ? answerByClick(utterance) : answerByVoice(utterance);
  }

  return {
    availableTools: () =>
      [...TOOL_DECLARATIONS.entries(), ...connectorTools.entries()]
        .filter(([, declaration]) => isAvailable(declaration))
        .map(([toolName]) => toolName),
    setConnectorTools: (allowed, servers) => {
      connectorTools = connectorDeclarations({
        allowed,
        servers,
        overrides: connectorOverrides,
      });
    },
    startTurn: (utterance, typed = null) => {
      currentTurn = { utterance: utterance === null ? null : userUtteranceSchema.parse(utterance) };
      if (typed !== null && typed.trim().length > 0) {
        typedTurns += 1;
        keepSaid({
          id: `typed-${String(typedTurns)}`,
          source: 'typed',
          text: typed,
          at: now().toISOString(),
        });
      }
      const spoken = currentTurn.utterance;
      if (spoken?.source !== 'microphone' || spoken.overlapsAssistantSpeech) return;
      heard.push(spoken);
      if (heard.length > UTTERANCES_KEPT) heard.shift();
      keepSaid({ id: spoken.id, source: 'microphone', text: spoken.text, at: spoken.capturedAt });
    },
    screen,
    markShown,
    markReadOut,
    answer,
    items: () => [...items.values()],
    presentedItems: () => [...items.values()].map(presented),
    sweep,
  };
}
