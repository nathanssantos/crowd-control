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
  settingSpokenIn,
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

function emptyAnswer(): AnswerOutcome {
  return { refusal: null, approved: [], denied: [], reproposed: [], unclear: [] };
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

function voiceRefusal(items: Iterable<ProposalItem>, capturedAt: number): GateRefusalReason {
  const readOut = [...items].filter((item) => item.readOutEndedAt !== null);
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

function judgeItem({ id, toolName, summary, payload }: ProposalItem): JudgeItem {
  return { id, toolName, summary, payload };
}

function voiceCandidates(items: Iterable<ProposalItem>, capturedAt: number): ProposalItem[] {
  return [...items].filter(
    (item) =>
      item.state === 'read_out' &&
      item.gateClass === 'authorize' &&
      answerWindowEnd(item, item.readOutEndedAt) > capturedAt &&
      capturedAt > at(item.readOutEndedAt ?? item.expiresAt),
  );
}

interface GateState {
  readonly dependencies: AssistantGateDependencies;
  readonly connectorOverrides: ConnectorOverrides;
  readonly items: Map<string, ProposalItem>;
  readonly coveredValues: Map<string, readonly string[]>;
  readonly done: DoneAction[];
  readonly undoTargets: Map<string, UndoEntry>;
  undoStack: UndoEntry[];
  connectorTools: Map<string, ToolDeclaration>;
  currentTurn: { utterance: UserUtterance | null };
  readonly heard: UserUtterance[];
  readonly said: PersonWords[];
  typedTurns: number;
}

function initialGateState(dependencies: AssistantGateDependencies): GateState {
  return {
    dependencies,
    connectorOverrides: dependencies.connectorOverrides ?? CONNECTOR_OVERRIDES,
    items: new Map(),
    coveredValues: new Map(),
    done: [],
    undoTargets: new Map(),
    undoStack: [],
    connectorTools: new Map(),
    currentTurn: { utterance: null },
    heard: [],
    said: [],
    typedTurns: 0,
  };
}

interface TurnStart {
  utterance: UserUtterance | null;
  typed: string | null;
}

function keepSaid(said: PersonWords[], words: PersonWords): void {
  said.push(words);
  if (said.length > UTTERANCES_KEPT) said.shift();
}

function beginTurn(state: GateState, { utterance, typed }: TurnStart): void {
  state.currentTurn = {
    utterance: utterance === null ? null : userUtteranceSchema.parse(utterance),
  };
  if (typed !== null && typed.trim().length > 0) {
    state.typedTurns += 1;
    keepSaid(state.said, {
      id: `typed-${String(state.typedTurns)}`,
      source: 'typed',
      text: typed,
      at: state.dependencies.now().toISOString(),
    });
  }
  const spoken = state.currentTurn.utterance;
  if (spoken?.source !== 'microphone' || spoken.overlapsAssistantSpeech) return;
  state.heard.push(spoken);
  if (state.heard.length > UTTERANCES_KEPT) state.heard.shift();
  keepSaid(state.said, {
    id: spoken.id,
    source: 'microphone',
    text: spoken.text,
    at: spoken.capturedAt,
  });
}

function createGateReading(state: GateState) {
  const { settings, now } = state.dependencies;
  function teamsSending(): boolean {
    return settings.read('teamsSending') === true;
  }
  return {
    declarationOf: (toolName: string): ToolDeclaration | undefined =>
      TOOL_DECLARATIONS.get(toolName) ?? state.connectorTools.get(toolName),
    speechLanguage: (): SpeechLanguage =>
      answerLanguageOf(settings.read('answerLanguage'), settings.read('voice')),
    autonomy: (): AssistantAutonomy => (settings.read('autonomy') === 'auto' ? 'auto' : 'manual'),
    teamsSending,
    isAvailable: (declaration: ToolDeclaration): boolean =>
      declaration.availability === 'always' || teamsSending(),
    presented: (item: ProposalItem): ProposalItem => {
      const covered = state.coveredValues.get(item.id);
      if (covered === undefined) return item;
      return { ...item, payload: coverValue(item.payload, covered) as ProposalItem['payload'] };
    },
    inTheConversation: <T extends { at: string }>(entries: readonly T[]): T[] => {
      const oldest = now().getTime() - CONVERSATION_WINDOW_MS;
      return entries.filter((entry) => at(entry.at) >= oldest);
    },
    openItemFor: (held: HeldCall): ProposalItem | undefined => {
      const digest = callDigest(held.toolName, held.payload);
      const moment = now().getTime();
      return [...state.items.values()].find(
        (item) =>
          item.payloadDigest === digest &&
          item.gateClass === held.gateClass &&
          OPEN_STATES.has(item.state) &&
          at(item.expiresAt) > moment,
      );
    },
  };
}

type GateReading = ReturnType<typeof createGateReading>;

interface RefusalDetail {
  toolName?: string;
  itemId?: string;
  utteranceId?: string;
}

function createGateRecords(state: GateState) {
  const { record, now } = state.dependencies;
  function refuse(reason: GateRefusalReason, detail: RefusalDetail): void {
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
  function replace(item: ProposalItem, changes: Partial<ProposalItem>): ProposalItem {
    const next = deepFreeze({ ...item, ...changes });
    state.items.set(item.id, next);
    return next;
  }
  return {
    refuse,
    refusedCall: (toolName: string, reason: GateRefusalReason): ScreenOutcome => {
      refuse(reason, { toolName });
      return { verdict: 'refused', reason };
    },
    refusedInput: (toolName: string, detail: string): ScreenOutcome => {
      refuse('invalid_input', { toolName });
      return { verdict: 'refused', reason: 'invalid_input', detail };
    },
    replace,
    sweep: (): void => {
      const moment = now().getTime();
      for (const item of state.items.values()) {
        if (OPEN_STATES.has(item.state) && at(item.expiresAt) <= moment) {
          replace(item, { state: 'expired' });
          record({ type: 'assistant.gate.expired', payload: { itemId: item.id } });
        }
      }
    },
  };
}

type GateRecords = ReturnType<typeof createGateRecords>;

interface GateParts {
  state: GateState;
  reading: GateReading;
  records: GateRecords;
}

interface ToolPayload {
  toolName: string;
  payload: unknown;
}

function createDoneLog({ state, reading }: GateParts) {
  const { now } = state.dependencies;
  function summaryForTheChecker({ toolName, payload }: ToolPayload, covered: readonly string[]) {
    const plain = coverValue(withoutBrainText(payload), covered) as Record<string, unknown>;
    return reading.declarationOf(toolName)?.summarize(plain) ?? toolName;
  }
  return function keepDone(call: ToolPayload, covered: readonly string[]): void {
    state.done.push({
      toolName: call.toolName,
      summary: summaryForTheChecker(call, covered),
      at: now().toISOString(),
    });
    const oldest = now().getTime() - CONVERSATION_WINDOW_MS;
    while (state.done.length > 0 && at(state.done[0]?.at ?? '') < oldest) state.done.shift();
  };
}

interface FreeRun {
  toolName: string;
  payload: unknown;
  summary: string;
  setting: SettingChange | null;
}

function createExecution(parts: GateParts) {
  const { state, records } = parts;
  const { record } = state.dependencies;
  const keepDone = createDoneLog(parts);
  function settle(itemId: string, setting: SettingChange | null): void {
    const undone = state.undoTargets.get(itemId);
    if (undone) {
      state.undoStack = state.undoStack.filter((entry) => entry !== undone);
      return;
    }
    if (setting) state.undoStack.push({ change: setting });
  }
  return {
    keepDone,
    execute: (item: ProposalItem): ScreenOutcome => {
      records.replace(item, { state: 'executed' });
      settle(item.id, item.setting);
      keepDone(item, state.coveredValues.get(item.id) ?? []);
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
    },
    runFree: ({ toolName, payload, summary, setting }: FreeRun): ScreenOutcome => {
      if (setting) state.undoStack.push({ change: setting });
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
    },
  };
}

type GateExecution = ReturnType<typeof createExecution>;

function createHolding({ state, reading, execution }: GateParts & { execution: GateExecution }) {
  const { record, now, newId } = state.dependencies;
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
    state.items.set(item.id, item);
    if (held.undoOf) state.undoTargets.set(item.id, held.undoOf);
    if (held.covered !== undefined) state.coveredValues.set(item.id, held.covered);
    record({ type: 'assistant.gate.proposed', payload: { item: reading.presented(item) } });
    return item;
  }
  return {
    propose,
    holdOrRun: (held: HeldCall, runsWhenApproved: boolean): ScreenOutcome => {
      const open = reading.openItemFor(held);
      if (open?.state === 'approved' && runsWhenApproved) return execution.execute(open);
      return { verdict: 'held', item: open ?? propose(held, null) };
    },
  };
}

type GateHolding = ReturnType<typeof createHolding>;

interface ActingParts extends GateParts {
  execution: GateExecution;
  holding: GateHolding;
}

interface SettingTarget {
  key: AssistantSettingKey;
  after: unknown;
}

function settingChange(settings: SettingsReader, { key, after }: SettingTarget): SettingChange {
  return deepFreeze({
    key,
    before: structuredClone(settings.read(key) ?? null) as SettingChange['before'],
    after: structuredClone(after) as SettingChange['after'],
  });
}

interface SettingHold {
  setting: SettingChange;
  undoOf: UndoEntry | null;
}

function settingCall(language: SpeechLanguage, { setting, undoOf }: SettingHold): HeldCall {
  const transition = { ...setting, key: setting.key as AssistantSettingKey };
  return {
    toolName: SETTING_CHANGE_TOOL,
    payload: { key: transition.key, value: setting.after },
    gateClass: 'authorize',
    summary: settingSummary(transition),
    spoken: settingSpokenIn(language, transition),
    setting,
    undoOf,
  };
}

function createSettingScreening(
  { state, reading, records, execution, holding }: ActingParts,
  screenChecked: ScreenChecked,
) {
  const { settings } = state.dependencies;
  return {
    screenSettingChange: (call: DeclaredCall): ScreenOutcome | Promise<ScreenOutcome> => {
      const { payload, declaration, facts } = call;
      const key = payload.key as string;
      if (!isSettingKey(key)) return records.refusedCall(SETTING_CHANGE_TOOL, 'unknown_setting');
      if (!isValidSettingValue(key, payload.value)) {
        return records.refusedInput(SETTING_CHANGE_TOOL, settingRangeSentence(key));
      }
      const setting = settingChange(settings, { key, after: payload.value });
      const transition = { key, before: setting.before, after: setting.after };
      const settingClass = settingClassOf(transition);
      if (settingClass === 'free') {
        const summary = settingSummary(transition);
        return execution.runFree({ toolName: SETTING_CHANGE_TOOL, payload, summary, setting });
      }
      const held = settingCall(reading.speechLanguage(), { setting, undoOf: null });
      if (settingClass === 'checked' && reading.autonomy() === 'auto') {
        return screenChecked({ held, declaration, facts });
      }
      return holding.holdOrRun(held, true);
    },
    screenSettingUndo: (): ScreenOutcome => {
      const last = state.undoStack.at(-1);
      if (!last) return records.refusedCall(SETTING_UNDO_TOOL, 'nothing_to_undo');
      const key = last.change.key as AssistantSettingKey;
      const setting = settingChange(settings, { key, after: last.change.before });
      return holding.holdOrRun(
        settingCall(reading.speechLanguage(), { setting, undoOf: last }),
        false,
      );
    },
  };
}

function createClassifyContext({ state, reading }: GateParts) {
  const { relay } = state.dependencies;
  return function classifyContext(facts: CallFacts): ClassifyContext {
    return {
      facts,
      teamsSending: reading.teamsSending(),
      autonomy: reading.autonomy(),
      relaysTheCurrentTurn: async (requestText) => {
        const turn = state.currentTurn;
        const { utterance } = turn;
        if (utterance?.source !== 'microphone' || utterance.overlapsAssistantSpeech) return false;
        const answer = await relay.isFaithfulRelay(utterance, requestText);
        return answer === 'yes' && turn === state.currentTurn;
      },
      personSaid: (utteranceId, quote) => {
        const said = state.heard.find((utterance) => utterance.id === utteranceId);
        const wanted = folded(quote);
        return said !== undefined && wanted.length > 0 && folded(said.text).includes(wanted);
      },
    };
  };
}

type ClassifyContextOf = ReturnType<typeof createClassifyContext>;

type ScreenChecked = (hold: CheckedHold) => Promise<ScreenOutcome>;

interface CheckedHold {
  held: HeldCall;
  declaration: ToolDeclaration;
  facts: CallFacts;
}

interface CheckOutcome {
  decision: CheckerDecision;
  heldItemId: string | null;
}

function checkedEvent(held: HeldCall, { decision, heldItemId }: CheckOutcome): AssistantGateEvent {
  const payloadDigest = callDigest(held.toolName, held.payload);
  const { toolName, summary } = held;
  return {
    type: 'assistant.gate.checked',
    payload: { toolName, payloadDigest, summary, decision, heldItemId },
  };
}

function checkedRunEvent(held: HeldCall): AssistantGateEvent {
  return {
    type: 'assistant.gate.executed',
    payload: {
      itemId: null,
      toolName: held.toolName,
      gateClass: 'checked',
      payloadDigest: callDigest(held.toolName, held.payload),
      summary: held.summary,
      setting: held.setting,
    },
  };
}

function createCheckedScreening({ state, reading, execution, holding }: ActingParts) {
  const { checker, record, now } = state.dependencies;
  async function checkerDecision({ held, declaration, facts }: CheckedHold) {
    const payload = withoutBrainText(held.payload) as Record<string, unknown>;
    try {
      const decision = await checker.check({
        call: {
          toolName: held.toolName,
          payload,
          summary: held.setting === null ? declaration.summarize(payload) : held.summary,
          facts,
        },
        said: reading.inTheConversation(state.said),
        done: reading.inTheConversation(state.done),
        now: now().toISOString(),
      });
      return decision === 'allow' ? 'allow' : 'ask';
    } catch {
      return 'ask';
    }
  }
  return async function screenChecked(hold: CheckedHold): Promise<ScreenOutcome> {
    const { held } = hold;
    if (reading.openItemFor(held) !== undefined) return holding.holdOrRun(held, true);
    const decision = await checkerDecision(hold);
    if (decision === 'ask') {
      const outcome = holding.holdOrRun(held, true);
      record(
        checkedEvent(held, {
          decision,
          heldItemId: outcome.verdict === 'held' ? outcome.item.id : null,
        }),
      );
      return outcome;
    }
    record(checkedEvent(held, { decision, heldItemId: null }));
    execution.keepDone(held, []);
    if (held.setting) state.undoStack.push({ change: held.setting });
    record(checkedRunEvent(held));
    return { verdict: 'run', gateClass: 'checked', itemId: null };
  };
}

interface DeclaredCall {
  toolName: string;
  payload: Record<string, unknown>;
  declaration: ToolDeclaration;
  facts: CallFacts;
}

interface SensitiveHold {
  held: HeldCall;
  declaration: ToolDeclaration;
  sensitive: SensitiveTyping;
}

interface ScreeningParts extends ActingParts {
  classifyContext: ClassifyContextOf;
}

function createClassifiedScreening(parts: ScreeningParts, screenChecked: ScreenChecked) {
  const { state, reading, records, execution, holding } = parts;
  function holdSensitive({ held, declaration, sensitive }: SensitiveHold): ScreenOutcome {
    const covered = sensitive.kind === 'project_secret' ? [] : sensitive.values;
    state.dependencies.protect?.(covered);
    const summary = declaration.summarize(coverValue(held.payload, covered) as typeof held.payload);
    const spoken = sensitiveSpoken(sensitive, reading.speechLanguage());
    return holding.holdOrRun({ ...held, summary, spoken, covered }, true);
  }
  return function screenClassified(
    call: DeclaredCall,
    classification: Classification,
  ): ScreenOutcome | Promise<ScreenOutcome> {
    const { toolName, payload, declaration } = call;
    if (classification.gateClass === 'free') {
      const summary = declaration.summarize(payload);
      return execution.runFree({ toolName, payload, summary, setting: null });
    }
    if (classification.gateClass === 'never') {
      return records.refusedCall(toolName, classification.reason ?? 'never');
    }
    if (classification.gateClass === 'screen_only' && classification.handOff) {
      const { handOff } = classification;
      state.dependencies.record({
        type: 'assistant.gate.handed_off',
        payload: { toolName, handOff },
      });
      return { verdict: 'hand_off', handOff };
    }
    const sensitive =
      classification.gateClass === 'authorize' ? classification.sensitive : undefined;
    const held: HeldCall = {
      toolName,
      payload,
      gateClass: classification.gateClass === 'screen_only' ? 'screen_only' : 'authorize',
      summary: declaration.summarize(payload),
      spoken: declaration.speak(payload, reading.speechLanguage()),
      setting: null,
      undoOf: null,
    };
    if (classification.gateClass === 'checked') {
      return screenChecked({ held, declaration, facts: call.facts });
    }
    if (sensitive === undefined) return holding.holdOrRun(held, true);
    return holdSensitive({ held, declaration, sensitive });
  };
}

function createScreening(parts: ScreeningParts) {
  const { reading, records, classifyContext } = parts;
  const screenChecked = createCheckedScreening(parts);
  const settingScreening = createSettingScreening(parts, screenChecked);
  const screenClassified = createClassifiedScreening(parts, screenChecked);
  return async function screen(
    call: ToolCall,
    facts: CallFacts = NO_FACTS,
  ): Promise<ScreenOutcome> {
    records.sweep();
    const { toolName } = call;
    const declaration = reading.declarationOf(toolName);
    if (!declaration) return records.refusedCall(toolName, 'unknown_tool');
    if (!reading.isAvailable(declaration)) return records.refusedCall(toolName, 'tool_unavailable');
    const payload = declaration.parse(call.input);
    if (!payload) return records.refusedCall(toolName, 'invalid_input');
    if (toolName === SETTING_CHANGE_TOOL) {
      return settingScreening.screenSettingChange({ toolName, payload, declaration, facts });
    }
    if (toolName === SETTING_UNDO_TOOL) return settingScreening.screenSettingUndo();
    const classification = await declaration.classify(payload, classifyContext(facts));
    return screenClassified({ toolName, payload, declaration, facts }, classification);
  };
}

function createPresenting({ state, records }: GateParts) {
  const { record } = state.dependencies;
  function present(
    itemIds: readonly string[],
    changes: (item: ProposalItem) => Partial<ProposalItem>,
  ): string[] {
    records.sweep();
    return itemIds.flatMap((itemId) => {
      const item = state.items.get(itemId);
      if (!item || !PRESENTABLE_STATES.has(item.state)) return [];
      const presented = { ...item, ...changes(item) };
      records.replace(item, { ...changes(item), expiresAt: lifeEnd(presented) });
      return [itemId];
    });
  }
  return {
    markShown: (itemIds: readonly string[], shownAt: string): void => {
      const shown = present(itemIds, (item) => ({
        state: item.state === 'read_out' ? 'read_out' : 'shown',
        shownAt,
      }));
      if (shown.length > 0) {
        record({ type: 'assistant.gate.shown', payload: { itemIds: shown, shownAt } });
      }
    },
    markReadOut: (itemIds: readonly string[], endedAt: string): void => {
      const read = present(itemIds, () => ({ state: 'read_out', readOutEndedAt: endedAt }));
      if (read.length > 0) {
        record({ type: 'assistant.gate.read_out', payload: { itemIds: read, endedAt } });
      }
    },
  };
}

interface Decision {
  state: 'approved' | 'denied' | 'altered';
  utterance: UserUtterance;
  replacement: ProposalItem | null;
}

function createDecisions({ state, records }: GateParts) {
  function decide(item: ProposalItem, { state: decision, utterance, replacement }: Decision) {
    const decided = records.replace(item, { state: decision });
    state.dependencies.record({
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
  return {
    decide,
    answerByClick: (utterance: Extract<UserUtterance, { source: 'click' }>): AnswerOutcome => {
      const item = state.items.get(utterance.itemId);
      const reason = clickRefusal(item, at(utterance.capturedAt));
      if (reason !== null || !item) {
        records.refuse(reason ?? 'unknown_item', {
          itemId: utterance.itemId,
          utteranceId: utterance.id,
        });
        return refusedAnswer(reason ?? 'unknown_item');
      }
      const approved = utterance.decision === 'approve';
      const decided = decide(item, {
        state: approved ? 'approved' : 'denied',
        utterance,
        replacement: null,
      });
      return {
        ...emptyAnswer(),
        approved: approved ? [decided] : [],
        denied: approved ? [] : [item.id],
      };
    },
  };
}

type GateDecisions = ReturnType<typeof createDecisions>;

interface JudgedItem {
  item: ProposalItem;
  verdict: JudgeVerdict;
  utterance: UserUtterance;
  outcome: AnswerOutcome;
}

interface Alteration {
  held: HeldCall;
  declaration: ToolDeclaration;
}

interface AnsweringParts extends ScreeningParts {
  decisions: GateDecisions;
}

function createAlteration({ state, reading, classifyContext }: AnsweringParts) {
  return async function alterationOf({ item, verdict }: JudgedItem): Promise<Alteration | null> {
    const declaration = reading.declarationOf(item.toolName);
    const altered = verdict.verdict === 'alter' ? declaration?.parse(verdict.payload) : null;
    if (!declaration || !altered || item.setting || state.coveredValues.has(item.id)) return null;
    const reclassified = heldClassOf(
      await declaration.classify(altered, classifyContext(NO_FACTS)),
    );
    if (reclassified === null) return null;
    const held: HeldCall = {
      toolName: item.toolName,
      payload: altered,
      gateClass: stricterHeld(item.gateClass, reclassified),
      summary: declaration.summarize(altered),
      spoken: declaration.speak(altered, reading.speechLanguage()),
      setting: null,
      undoOf: null,
    };
    return { held, declaration };
  };
}

function createVerdicts(parts: AnsweringParts) {
  const { holding, decisions } = parts;
  const { decide } = decisions;
  const alterationOf = createAlteration(parts);
  async function alter(judged: JudgedItem): Promise<void> {
    const { item, utterance, outcome } = judged;
    const alteration = await alterationOf(judged);
    if (alteration === null) {
      outcome.unclear.push(item.id);
      return;
    }
    const { held, declaration } = alteration;
    const { shrinkableLists } = declaration;
    if (
      held.gateClass === item.gateClass &&
      narrows({ original: item.payload, altered: held.payload, shrinkableLists })
    ) {
      const narrowed = holding.propose(held, item);
      decide(item, { state: 'altered', utterance, replacement: narrowed });
      outcome.approved.push(decide(narrowed, { state: 'approved', utterance, replacement: null }));
      return;
    }
    const fresh = holding.propose(held, null);
    decide(item, { state: 'altered', utterance, replacement: fresh });
    outcome.reproposed.push(fresh);
  }
  return async function applyVerdict(judged: JudgedItem): Promise<void> {
    const { item, verdict, utterance, outcome } = judged;
    if (verdict.verdict === 'approve') {
      outcome.approved.push(decide(item, { state: 'approved', utterance, replacement: null }));
      return;
    }
    if (verdict.verdict === 'deny') {
      decide(item, { state: 'denied', utterance, replacement: null });
      outcome.denied.push(item.id);
      return;
    }
    await alter(judged);
  };
}

type MicrophoneUtterance = Extract<UserUtterance, { source: 'microphone' }>;

interface Candidates {
  utterance: MicrophoneUtterance;
  candidates: ProposalItem[];
}

function createVoiceAnswers(parts: AnsweringParts) {
  const { state, reading, records } = parts;
  const { judge, record } = state.dependencies;
  const applyVerdict = createVerdicts(parts);
  async function judgedOutcome({ utterance, candidates }: Candidates): Promise<AnswerOutcome> {
    const verdicts = await judge.decide(
      candidates.map(reading.presented).map(judgeItem),
      utterance,
    );
    const outcome = emptyAnswer();
    const judged = new Set<string>();
    for (const verdict of verdicts) {
      const item = state.items.get(verdict.itemId);
      const isCandidate = candidates.some((candidate) => candidate.id === verdict.itemId);
      if (!item || !isCandidate || judged.has(item.id) || item.state !== 'read_out') {
        const reason = item?.gateClass === 'screen_only' ? 'voice_on_screen_only' : 'unknown_item';
        records.refuse(reason, { itemId: verdict.itemId, utteranceId: utterance.id });
        continue;
      }
      judged.add(item.id);
      await applyVerdict({ item, verdict, utterance, outcome });
    }
    for (const candidate of candidates) {
      if (!judged.has(candidate.id)) outcome.unclear.push(candidate.id);
    }
    return outcome;
  }
  return async function answerByVoice(utterance: MicrophoneUtterance): Promise<AnswerOutcome> {
    const capturedAt = at(utterance.capturedAt);
    if (utterance.overlapsAssistantSpeech) {
      records.refuse('own_voice', { utteranceId: utterance.id });
      return refusedAnswer('own_voice');
    }
    const candidates = voiceCandidates(state.items.values(), capturedAt);
    if (candidates.length === 0) {
      const reason = voiceRefusal(state.items.values(), capturedAt);
      records.refuse(reason, { utteranceId: utterance.id });
      return refusedAnswer(reason);
    }
    const outcome = await judgedOutcome({ utterance, candidates });
    if (outcome.unclear.length > 0) {
      record({
        type: 'assistant.gate.unclear',
        payload: { itemIds: outcome.unclear, utteranceId: utterance.id },
      });
    }
    return outcome;
  };
}

function createGateParts(dependencies: AssistantGateDependencies): AnsweringParts {
  const state = initialGateState(dependencies);
  const base: GateParts = {
    state,
    reading: createGateReading(state),
    records: createGateRecords(state),
  };
  const execution = createExecution(base);
  const holding = createHolding({ ...base, execution });
  const acting: ActingParts = { ...base, execution, holding };
  return {
    ...acting,
    classifyContext: createClassifyContext(base),
    decisions: createDecisions(base),
  };
}

export function createAssistantGate(dependencies: AssistantGateDependencies): AssistantGate {
  const parts = createGateParts(dependencies);
  const { state, reading, records, decisions } = parts;
  const answerByVoice = createVoiceAnswers(parts);
  return {
    availableTools: () =>
      [...TOOL_DECLARATIONS.entries(), ...state.connectorTools.entries()]
        .filter(([, declaration]) => reading.isAvailable(declaration))
        .map(([toolName]) => toolName),
    setConnectorTools: (allowed, servers) => {
      state.connectorTools = connectorDeclarations({
        allowed,
        servers,
        overrides: state.connectorOverrides,
      });
    },
    startTurn: (utterance, typed = null) => {
      beginTurn(state, { utterance, typed });
    },
    screen: createScreening(parts),
    ...createPresenting(parts),
    answer: async (raw) => {
      records.sweep();
      const utterance = userUtteranceSchema.parse(raw);
      return utterance.source === 'click'
        ? decisions.answerByClick(utterance)
        : answerByVoice(utterance);
    },
    items: () => [...state.items.values()],
    presentedItems: () => [...state.items.values()].map(reading.presented),
    sweep: records.sweep,
  };
}
