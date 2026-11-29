import {
  type AssistantGateEvent,
  type CheckerDecision,
  DEFAULT_ASSISTANT_SETTINGS,
  type AssistantSettingKey,
  type AssistantToolName,
  assistantToolId,
  type JudgeVerdict,
  type RelayAnswer,
  type UserUtterance,
} from '@crowd-control/protocol';
import { type CallFacts, createAssistantGate, type JudgeItem, NO_FACTS } from '../index.ts';
import {
  type CheckerScript,
  createScriptedChecker,
  createScriptedJudge,
  createScriptedRelay,
} from '../scripted.ts';

const START = Date.parse('2026-11-28T12:00:00.000Z');

export const SAMPLE_INPUTS: Readonly<Record<AssistantToolName, Record<string, unknown>>> = {
  read_situation: {},
  read_session: { sessionId: 'shop-1' },
  read_loop: { projectId: 'shop', scope: 'epic-9' },
  read_pendings: { projectId: 'shop' },
  read_setup: { projectId: null },
  read_memory: { note: null },
  read_project_card: { project: 'shop' },
  read_env_names: { project: 'shop' },
  read_rule_source: { source: 'owner_rules' },
  open_session: { project: 'shop', request: 'roda os testes' },
  read_file: { path: 'shop/README.md' },
  list_folder: { path: 'shop' },
  search_files: { path: 'shop', name: 'README' },
  slack_read: { channel: '#deploys' },
  teams_read: { chat: 'Plantão' },
  open_app: { app: 'Calendar' },
  list_windows: {},
  focus_window: { windowId: 'w-1' },
  focus_terminal: { sessionId: 'shop-1' },
  notify: { title: 'Pronto', body: '' },
  ask_you: { what: 'Entrar no portal', windowId: null },
  loop_pause: { projectId: 'shop', scope: 'epic-9' },
  loop_resume: { projectId: 'shop', scope: 'epic-9' },
  browser_navigate: { url: 'https://example.com/board' },
  browser_read: {},
  mute: {},
  stop_speaking: {},
  conversation_open: {},
  conversation_close: {},
  quiet_mode: { on: true },
  wake_diagnose: { on: true },
  read_wake_heard: {},
  slack_send: { recipients: ['#deploys', '@revisor'], text: 'Subiu a versão' },
  teams_send: { recipients: ['Plantão'], text: 'Subiu a versão' },
  publish: { projectId: 'shop', target: 'relatório' },
  merge: { projectId: 'shop', pullRequest: '#12' },
  log_hours: { card: 'SHOP-7', minutes: 30, note: 'Revisão' },
  memory_write: {
    title: 'Canal de deploy',
    quote: 'o canal de deploy é o #deploys',
    utteranceId: 'utterance-memory',
  },
  memory_correct: {
    note: 'canal-de-deploy',
    quote: 'o canal de deploy é o #deploys',
    utteranceId: 'utterance-memory',
  },
  memory_remove: { note: 'canal-de-deploy' },
  memory_undo: {},
  settings_list: {},
  setting_change: { key: 'model', value: 'sonnet' },
  setting_undo: {},
  loop_set_mode: { projectId: 'shop', scope: 'epic-9', mode: 'economico' },
  browser_click: { target: 'Salvar' },
  browser_type: { target: 'Busca', text: 'relatório' },
  browser_submit: { target: 'Formulário de busca' },
  agent_request: { sessionId: 'shop-1', text: 'roda os testes' },
  agent_answer: { sessionId: 'shop-1', answer: 'a segunda opção' },
  agent_permission: { sessionId: 'shop-1', decision: 'allow' },
  deploy: { projectId: 'shop', environment: 'produção' },
  delete: { target: 'branch velha', recoverable: false },
};

export function tool(name: AssistantToolName): string {
  return assistantToolId(name);
}

export interface HarnessOptions {
  settings?: Partial<Record<AssistantSettingKey, unknown>>;
  judge?: (items: readonly JudgeItem[], utterance: UserUtterance) => readonly JudgeVerdict[];
  relay?: RelayAnswer | ((utterance: UserUtterance, requestText: string) => RelayAnswer);
  checker?: CheckerDecision | CheckerScript;
  protect?: (values: readonly string[]) => void;
}

export function createHarness(options: HarnessOptions = {}) {
  let clock = START;
  let nextId = 0;
  let utteranceId = 0;
  const events: AssistantGateEvent[] = [];
  const settings: Partial<Record<AssistantSettingKey, unknown>> = {
    name: 'Case',
    wakeByVoice: true,
    model: 'opus',
    teamsSending: false,
    autonomy: DEFAULT_ASSISTANT_SETTINGS.autonomy,
    ...options.settings,
  };
  const script = { judge: options.judge ?? (() => []) };
  const relayAnswer = options.relay ?? 'no';
  const judge = createScriptedJudge((items, utterance) => script.judge(items, utterance));
  const relay = createScriptedRelay((utterance, requestText) =>
    typeof relayAnswer === 'function' ? relayAnswer(utterance, requestText) : relayAnswer,
  );
  const checkerAnswer = options.checker ?? 'ask';
  const checker = createScriptedChecker((request) =>
    typeof checkerAnswer === 'function' ? checkerAnswer(request) : checkerAnswer,
  );
  const gate = createAssistantGate({
    judge,
    relay,
    checker,
    settings: { read: (key) => settings[key] },
    record: (event) => events.push(event),
    ...(options.protect === undefined ? {} : { protect: options.protect }),
    now: () => new Date(clock),
    newId: () => {
      nextId += 1;
      return `item-${String(nextId)}`;
    },
  });

  const iso = (offsetMs = 0) => new Date(clock + offsetMs).toISOString();

  return {
    gate,
    events,
    settings,
    judge,
    relay,
    checker,
    script,
    iso,
    advance(ms: number) {
      clock += ms;
    },
    screen(name: AssistantToolName, input?: Record<string, unknown>, facts: CallFacts = NO_FACTS) {
      return gate.screen({ toolName: tool(name), input: input ?? SAMPLE_INPUTS[name] }, facts);
    },
    show(itemIds: string[]) {
      gate.markShown(itemIds, iso());
    },
    readOut(itemIds: string[]) {
      gate.markReadOut(itemIds, iso());
    },
    mic(text: string, options: { offsetMs?: number; overlaps?: boolean } = {}): UserUtterance {
      utteranceId += 1;
      return {
        id: `utterance-${String(utteranceId)}`,
        source: 'microphone',
        text,
        capturedAt: iso(options.offsetMs ?? 1000),
        overlapsAssistantSpeech: options.overlaps ?? false,
      };
    },
    click(
      itemId: string,
      decision: 'approve' | 'deny',
      options: { offsetMs?: number } = {},
    ): UserUtterance {
      utteranceId += 1;
      return {
        id: `utterance-${String(utteranceId)}`,
        source: 'click',
        text: decision === 'approve' ? 'Autorizar' : 'Negar',
        capturedAt: iso(options.offsetMs ?? 1000),
        itemId,
        decision,
      };
    },
    executed() {
      return events.flatMap((event) => (event.type === 'assistant.gate.executed' ? [event] : []));
    },
    eventsOf<T extends AssistantGateEvent['type']>(type: T) {
      return events.filter(
        (event): event is Extract<AssistantGateEvent, { type: T }> => event.type === type,
      );
    },
  };
}

export type Harness = ReturnType<typeof createHarness>;

export function createManualHarness(options: HarnessOptions = {}) {
  return createHarness({ ...options, settings: { autonomy: 'manual', ...options.settings } });
}
