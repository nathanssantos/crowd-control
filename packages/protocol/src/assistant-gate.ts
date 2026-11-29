import { z } from 'zod';
import { ROOT_ASSISTANT_ID } from './assistant-defaults.ts';

export const ASSISTANT_TOOL_SERVER = 'assistant';

export function assistantToolId(name: string): string {
  return `mcp__${ASSISTANT_TOOL_SERVER}__${name}`;
}

export const ITEM_LIFE_MS = 1000 * 60 * 2; // 2 min
export const ITEM_CEILING_MS = 1000 * 60 * 10; // 10 min

export const ASSISTANT_AUTONOMY_MODES = ['manual', 'auto'] as const;
export type AssistantAutonomy = (typeof ASSISTANT_AUTONOMY_MODES)[number];

export const gateClassSchema = z.enum(['free', 'checked', 'authorize', 'screen_only', 'never']);
export type GateClass = z.infer<typeof gateClassSchema>;

export const heldClassSchema = z.enum(['authorize', 'screen_only']);
export type HeldClass = z.infer<typeof heldClassSchema>;

export const proposalItemStateSchema = z.enum([
  'proposed',
  'shown',
  'read_out',
  'approved',
  'denied',
  'altered',
  'executed',
  'expired',
]);
export type ProposalItemState = z.infer<typeof proposalItemStateSchema>;

const name = z.string().trim().min(1);
const timestamp = z.iso.datetime();
const projectId = name;
const sessionId = name;
const loopScope = name;
const nothing = z.object({});
const loopTarget = z.object({ projectId, scope: loopScope });

export const MEMORY_TITLE_LENGTH = 60;
export const SECRET_FILE_MODES = ['names', 'read'] as const;
export type SecretFileMode = (typeof SECRET_FILE_MODES)[number];

export const browserFieldKindSchema = z.enum(['password', 'one_time_code', 'payment', 'other']);
export type BrowserFieldKind = z.infer<typeof browserFieldKindSchema>;

export const assistantToolInputSchemas = {
  read_situation: nothing,
  read_session: z.object({ sessionId }),
  read_loop: loopTarget,
  read_pendings: z.object({ projectId }),
  read_setup: z.object({ projectId: projectId.nullable() }),
  read_memory: z.object({ note: name.nullable() }),
  read_project_card: z.object({ project: name }),
  read_env_names: z.object({ project: name }),
  read_rule_source: z.object({
    source: z.enum(['owner_rules', 'project_memory']),
    project: name.optional(),
    file: name.optional(),
  }),
  open_session: z.object({ project: name, worktree: name.optional(), request: name }),
  read_file: z.object({
    path: name,
    fromLine: z.number().int().positive().optional(),
    toLine: z.number().int().positive().optional(),
  }),
  list_folder: z.object({ path: name }),
  search_files: z.object({
    path: name,
    name: name.optional(),
    content: name.optional(),
  }),
  slack_read: z.object({ channel: name }),
  teams_read: z.object({ chat: name }),
  open_app: z.object({ app: name }),
  list_windows: nothing,
  focus_window: z.object({ windowId: name }),
  focus_terminal: z.object({ sessionId }),
  notify: z.object({ title: name, body: z.string() }),
  ask_you: z.object({ what: name, windowId: name.nullable() }),
  loop_pause: loopTarget,
  loop_resume: loopTarget,
  browser_navigate: z.object({ url: z.url() }),
  browser_read: nothing,
  mute: nothing,
  stop_speaking: nothing,
  conversation_open: nothing,
  conversation_close: nothing,
  quiet_mode: z.object({ on: z.boolean() }),
  wake_diagnose: z.object({ on: z.boolean() }),
  read_wake_heard: nothing,
  slack_send: z.object({ recipients: z.array(name).min(1), text: name }),
  teams_send: z.object({ recipients: z.array(name).min(1), text: name }),
  publish: z.object({ projectId, target: name }),
  merge: z.object({ projectId, pullRequest: name }),
  log_hours: z.object({ card: name, minutes: z.number().int().positive(), note: name }),
  memory_write: z.object({
    title: z.string().trim().min(1).max(MEMORY_TITLE_LENGTH),
    quote: name,
    utteranceId: name,
  }),
  memory_correct: z.object({ note: name, quote: name, utteranceId: name }),
  memory_remove: z.object({ note: name }),
  memory_undo: nothing,
  settings_list: z.object({ key: name.optional() }),
  setting_change: z.object({ key: name, value: z.json() }),
  setting_undo: nothing,
  loop_set_mode: z.object({ projectId, scope: loopScope, mode: name }),
  browser_click: z.object({ target: name }),
  browser_type: z.object({ target: name, text: z.string().min(1) }),
  browser_submit: z.object({ target: name }),
  agent_request: z.object({ sessionId, text: name }),
  agent_answer: z.object({ sessionId, answer: name }),
  agent_permission: z.object({ sessionId, decision: z.enum(['allow', 'deny']) }),
  deploy: z.object({ projectId, environment: name }),
  delete: z.object({ target: name, recoverable: z.boolean() }),
} as const;

export type AssistantToolName = keyof typeof assistantToolInputSchemas;
export type AssistantToolInput<T extends AssistantToolName> = z.infer<
  (typeof assistantToolInputSchemas)[T]
>;

const utteranceBase = { id: name, text: z.string(), capturedAt: timestamp };

export const userUtteranceSchema = z.discriminatedUnion('source', [
  z.object({
    ...utteranceBase,
    source: z.literal('microphone'),
    overlapsAssistantSpeech: z.boolean(),
  }),
  z.object({
    ...utteranceBase,
    source: z.literal('click'),
    itemId: name,
    decision: z.enum(['approve', 'deny']),
  }),
]);
export type UserUtterance = z.infer<typeof userUtteranceSchema>;

export const settingChangeSchema = z.object({
  key: name,
  before: z.json(),
  after: z.json(),
});
export type SettingChange = z.infer<typeof settingChangeSchema>;

function withSpokenSentence(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || 'spoken' in value) return value;
  const { summary } = value as { summary?: unknown };
  return { ...value, spoken: summary };
}

export const proposalItemSchema = z.preprocess(
  withSpokenSentence,
  z.object({
    id: name,
    assistantId: name.default(ROOT_ASSISTANT_ID),
    toolName: name,
    gateClass: heldClassSchema,
    payload: z.record(z.string(), z.json()),
    payloadDigest: name,
    summary: name,
    spoken: name,
    state: proposalItemStateSchema,
    proposedAt: timestamp,
    shownAt: timestamp.nullable(),
    readOutEndedAt: timestamp.nullable(),
    expiresAt: timestamp,
    ceilingAt: timestamp,
    replaces: name.nullable(),
    setting: settingChangeSchema.nullable(),
    undo: z.boolean(),
    sensitive: z.boolean().optional(),
  }),
);
export type ProposalItem = z.infer<typeof proposalItemSchema>;

export const judgeVerdictSchema = z.discriminatedUnion('verdict', [
  z.object({ itemId: name, verdict: z.literal('approve') }),
  z.object({ itemId: name, verdict: z.literal('deny') }),
  z.object({ itemId: name, verdict: z.literal('unclear') }),
  z.object({ itemId: name, verdict: z.literal('alter'), payload: z.record(z.string(), z.json()) }),
]);
export type JudgeVerdict = z.infer<typeof judgeVerdictSchema>;

export const judgeAnswerSchema = z.object({ verdicts: z.array(judgeVerdictSchema) });
export type JudgeAnswer = z.infer<typeof judgeAnswerSchema>;

export const checkerDecisionSchema = z.enum(['allow', 'ask']);
export type CheckerDecision = z.infer<typeof checkerDecisionSchema>;

export const relayAnswerSchema = z.enum(['yes', 'no', 'unclear']);
export type RelayAnswer = z.infer<typeof relayAnswerSchema>;

export const gateRefusalReasonSchema = z.enum([
  'unknown_tool',
  'tool_unavailable',
  'invalid_input',
  'never',
  'unknown_setting',
  'nothing_to_undo',
  'own_voice',
  'before_shown',
  'before_read_out',
  'expired',
  'already_used',
  'voice_on_screen_only',
  'not_awaiting',
  'unknown_item',
  'not_from_the_person',
  'secret_file',
  'secret_value',
  'blind_typing',
  'unknown_page',
]);
export type GateRefusalReason = z.infer<typeof gateRefusalReasonSchema>;

export const gateDecisionSchema = z.enum(['approved', 'denied', 'altered']);
export type GateDecision = z.infer<typeof gateDecisionSchema>;

export const handOffSchema = z.object({
  toolName: name,
  input: z.record(z.string(), z.json()),
});
export type HandOff = z.infer<typeof handOffSchema>;

export const assistantGateEventPayloadSchemas = {
  'assistant.gate.proposed': z.object({ item: proposalItemSchema }),
  'assistant.gate.shown': z.object({ itemIds: z.array(name), shownAt: timestamp }),
  'assistant.gate.read_out': z.object({ itemIds: z.array(name), endedAt: timestamp }),
  'assistant.gate.decided': z.object({
    itemId: name,
    decision: gateDecisionSchema,
    utteranceId: name,
    source: z.enum(['microphone', 'click']),
    replacementItemId: name.nullable(),
  }),
  'assistant.gate.unclear': z.object({ itemIds: z.array(name), utteranceId: name }),
  'assistant.gate.executed': z.object({
    itemId: name.nullable(),
    toolName: name,
    gateClass: gateClassSchema,
    payloadDigest: name,
    summary: name,
    setting: settingChangeSchema.nullable(),
  }),
  'assistant.gate.refused': z.object({
    toolName: name.nullable(),
    reason: gateRefusalReasonSchema,
    itemId: name.nullable(),
    utteranceId: name.nullable(),
  }),
  'assistant.gate.checked': z.object({
    toolName: name,
    payloadDigest: name,
    summary: name,
    decision: checkerDecisionSchema,
    heldItemId: name.nullable(),
  }),
  'assistant.gate.handed_off': z.object({ toolName: name, handOff: handOffSchema }),
  'assistant.gate.expired': z.object({ itemId: name }),
} as const;

export type AssistantGateEventType = keyof typeof assistantGateEventPayloadSchemas;
export type AssistantGateEvent = {
  [T in AssistantGateEventType]: {
    type: T;
    payload: z.infer<(typeof assistantGateEventPayloadSchemas)[T]>;
  };
}[AssistantGateEventType];
