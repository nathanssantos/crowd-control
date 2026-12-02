import { z } from 'zod';
import { DEFAULT_ASSISTANT_VALUES, ROOT_ASSISTANT_ID } from './assistant-defaults.ts';

export { ROOT_ASSISTANT_ID };
import {
  ASSISTANT_AUTONOMY_MODES,
  type AssistantAutonomy,
  proposalItemSchema,
  SECRET_FILE_MODES,
} from './assistant-gate.ts';
import { attachedImageSchema } from './assistant-attachments.ts';
import {
  ASSISTANT_ITEMS_ROUTE,
  assistantCommandSchema,
  type ItemAnswerBody,
  openedConversationSchema,
  projectConversationSchema,
} from './assistant-service.ts';
import { WAIT_OUTCOMES, waitKindSchema } from './observation.ts';

export const ASSISTANT_NAME_PLACEHOLDER = '{nome}';
export const ASSISTANT_ROUTE = '/api/assistant';
export const ASSISTANT_LEVELS_SOCKET_PATH = '/api/assistant/levels';
export const ASSISTANT_WIDGET_PATH = '/assistant?surface=widget';
export const ASSISTANT_WINDOW_ROUTE = '/api/assistant/window';
export const ASSISTANT_TURN_REPORT_PREFIX = 'assistant.turn ';
export const ASSISTANT_DICTATE_ROUTE = '/api/assistant/dictate';
export const ASSISTANT_ANNOUNCE_ROUTE = '/api/assistant/announce';
export const ASSISTANT_CONVERSATION_ROUTE = '/api/assistant/conversation';
export const ASSISTANT_PENDING_REQUEST_ROUTE = '/api/assistant/pending-request';
export const PENDING_REQUEST_ACTIONS = ['send', 'cancel'] as const;
export type PendingRequestAction = (typeof PENDING_REQUEST_ACTIONS)[number];
export const pendingRequestBodySchema = z.object({
  action: z.enum(PENDING_REQUEST_ACTIONS),
  folder: z.string().min(1).optional(),
});
export const faceFolderBodySchema = z.object({ folder: z.string().min(1).optional() }).default({});
export const FACE_FOLDER_PARAMETER = 'folder';
export const ASSISTANTS_ROUTE = '/api/assistants';
export const ASSISTANT_IDENTITY_ROUTE = '/api/assistant/identity';
export const ASSISTANT_OF_WINDOW_ROUTE = '/api/assistant/window-assistant';
export const ASSISTANT_WINDOW_FACE_ROUTE = '/api/assistant/window-face';
export const ASSISTANT_HOME_FOLDER = 'assistant';
export const ASSISTANT_FILE_FOLDER = '.claude';
export const ASSISTANT_FILE = 'assistant.md';
export const ASSISTANT_LOCAL_FILE = 'assistant.local.md';

export function itemShownRoute(itemId: string): string {
  return `${ASSISTANT_ITEMS_ROUTE}/${encodeURIComponent(itemId)}/shown`;
}

export function itemAnswerRoute(itemId: string): string {
  return `${ASSISTANT_ITEMS_ROUTE}/${encodeURIComponent(itemId)}/answer`;
}
export const ASSISTANT_CAPTIONS_KEPT = 30;

const ASSISTANT_NAME_LENGTH = 40;
const PHRASE_LENGTH = 60;
const MOST_PHRASES = 8;
const SETTING_TEXT_LENGTH = 200;
const LAST_WEEKDAY = 6;
const ANNOUNCEMENT_LENGTH = 400;
const MIN_CONVERSATION_SECONDS = 5;
const MAX_CONVERSATION_SECONDS = 600;
const SHORTEST_END_OF_SPEECH_MS = 400;
const LONGEST_END_OF_SPEECH_MS = 3000;
export const SLOWEST_SPEECH_RATE = 0.7;
export const FASTEST_SPEECH_RATE = 1.3;
export const SPEECH_RATE_STEP = 0.05;
export const LONGEST_PROJECT_REQUEST_DELAY_MS = 10000;
export const PROJECT_REQUEST_DELAY_STEP_MS = 500;

export const EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type EffortLevel = (typeof EFFORT_LEVELS)[number];

export const ASSISTANT_MODELS_ROUTE = '/api/assistant/models';
export const ASSISTANT_VOICES_ROUTE = '/api/assistant/voices';

export function voiceInstallPath(voiceId: string): string {
  return `${ASSISTANT_VOICES_ROUTE}/${encodeURIComponent(voiceId)}/install`;
}

export const VOICE_LANGUAGES = ['pt-BR', 'en-US', 'en-GB'] as const;
export type VoiceLanguage = (typeof VOICE_LANGUAGES)[number];

export const assistantVoiceSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  language: z.enum(VOICE_LANGUAGES),
  accent: z.string(),
  gender: z.string(),
  grade: z.string().nullable(),
  installed: z.boolean(),
  sizeBytes: z.number().int().nonnegative(),
});
export type AssistantVoice = z.infer<typeof assistantVoiceSchema>;

export const assistantVoicesResponseSchema = z.object({ voices: z.array(assistantVoiceSchema) });

export const VOICE_INSTALL_REFUSALS = ['tls', 'checksum', 'network', 'unknown_voice'] as const;
export type VoiceInstallRefusal = (typeof VOICE_INSTALL_REFUSALS)[number];

export const ANSWER_LANGUAGES = ['voice', 'pt-BR', 'en'] as const;
export type AnswerLanguage = (typeof ANSWER_LANGUAGES)[number];

export const assistantModelSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  effortLevels: z.array(z.string()),
});
export type AssistantModel = z.infer<typeof assistantModelSchema>;

export const assistantModelsResponseSchema = z.object({ models: z.array(assistantModelSchema) });

export const FALLBACK_ASSISTANT_MODELS: readonly AssistantModel[] = [
  { id: 'opus', label: 'Opus', effortLevels: [...EFFORT_LEVELS] },
  { id: 'sonnet', label: 'Sonnet', effortLevels: [...EFFORT_LEVELS] },
  { id: 'haiku', label: 'Haiku', effortLevels: [...EFFORT_LEVELS] },
];

export type Autonomy = AssistantAutonomy;

const clockTimeSchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u);
const phraseSchema = z.string().trim().min(1).max(PHRASE_LENGTH);

export const listeningHoursSchema = z.object({
  enabled: z.boolean(),
  start: clockTimeSchema,
  end: clockTimeSchema,
  days: z.array(z.number().int().min(0).max(LAST_WEEKDAY)),
});
export type ListeningHours = z.infer<typeof listeningHoursSchema>;

const PERCENT_TRAIT = z.number().int().min(0).max(100);

const STEP_TOLERANCE = 1e-6;

export function isSpeechRateStep(rate: number): boolean {
  const steps = rate / SPEECH_RATE_STEP;
  return Math.abs(steps - Math.round(steps)) < STEP_TOLERANCE;
}

export const assistantAudioDeviceSchema = z.object({
  id: z.string().min(1).max(SETTING_TEXT_LENGTH),
  name: z.string().min(1).max(SETTING_TEXT_LENGTH),
});
export type AssistantAudioDevice = z.infer<typeof assistantAudioDeviceSchema>;

export const assistantAudioDevicesSchema = z.object({
  input: assistantAudioDeviceSchema.nullable(),
  output: assistantAudioDeviceSchema.nullable(),
  inputs: z.array(assistantAudioDeviceSchema),
  outputs: z.array(assistantAudioDeviceSchema),
});
export type AssistantAudioDevices = z.infer<typeof assistantAudioDevicesSchema>;

export const assistantSettingsObjectSchema = z.object({
  name: z.string().trim().min(1).max(ASSISTANT_NAME_LENGTH),
  wakeByVoice: z.boolean(),
  wakePhrases: z.array(phraseSchema).min(1).max(MOST_PHRASES),
  stopPhrases: z.array(phraseSchema).max(MOST_PHRASES),
  closingPhrases: z.array(phraseSchema).max(MOST_PHRASES),
  conversationIdleSeconds: z
    .number()
    .int()
    .min(MIN_CONVERSATION_SECONDS)
    .max(MAX_CONVERSATION_SECONDS),
  endOfSpeechMs: z.number().int().min(SHORTEST_END_OF_SPEECH_MS).max(LONGEST_END_OF_SPEECH_MS),
  home: z.string().trim().min(1).max(SETTING_TEXT_LENGTH).nullable(),
  personaPath: z.string().trim().min(1).max(SETTING_TEXT_LENGTH).nullable(),
  model: z.string().trim().min(1).max(PHRASE_LENGTH),
  voice: z.string().trim().min(1).max(PHRASE_LENGTH),
  voiceOn: z.boolean(),
  speechVolume: z.number().min(0).max(1),
  inputDevice: assistantAudioDeviceSchema.nullable(),
  outputDevice: assistantAudioDeviceSchema.nullable(),
  speechRate: z
    .number()
    .min(SLOWEST_SPEECH_RATE)
    .max(FASTEST_SPEECH_RATE)
    .refine(isSpeechRateStep, {
      error: `the speech rate moves in steps of ${String(SPEECH_RATE_STEP)}`,
    }),
  projectRequestDelayMs: z.number().int().min(0).max(LONGEST_PROJECT_REQUEST_DELAY_MS),
  reviewBeforeSending: z.boolean(),
  nameWatermark: z.boolean(),
  listeningHours: listeningHoursSchema,
  teamsSending: z.boolean(),
  allowedConnectors: z.array(z.string().trim().min(1).max(PHRASE_LENGTH)).nullable(),
  allowedMcpServers: z.array(z.string().trim().min(1).max(PHRASE_LENGTH)).nullable(),
  claudeInChrome: z.boolean(),
  autonomy: z.enum(ASSISTANT_AUTONOMY_MODES),
  secretFiles: z.record(z.string().trim().min(1).max(PHRASE_LENGTH), z.enum(SECRET_FILE_MODES)),
  color: z.string().trim().min(1).max(PHRASE_LENGTH).nullable(),
  effort: z.enum(EFFORT_LEVELS).nullable(),
  answerLanguage: z.enum(ANSWER_LANGUAGES),
});

function fromStored(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value;
  const { speech, ...stored } = value as Record<string, unknown>;
  return {
    ...DEFAULT_ASSISTANT_VALUES,
    ...(speech === 'silent' ? { voiceOn: false } : {}),
    ...stored,
  };
}

export const assistantSettingsSchema = z.preprocess(fromStored, assistantSettingsObjectSchema);
export type AssistantSettings = z.infer<typeof assistantSettingsObjectSchema>;

export const assistantSettingSchemas = {
  ...assistantSettingsObjectSchema.shape,
  personaText: z.string().min(1),
  personaTraits: z.record(z.string().trim().min(1), PERCENT_TRAIT),
} as const;
export type AssistantSettingKey = keyof typeof assistantSettingSchemas;

export const assistantSettingsPatchSchema = assistantSettingsObjectSchema.partial();
export type AssistantSettingsPatch = z.infer<typeof assistantSettingsPatchSchema>;

export const DEFAULT_ASSISTANT_SETTINGS: AssistantSettings =
  assistantSettingsSchema.parse(DEFAULT_ASSISTANT_VALUES);

export function assistantSettingsOf(settings: {
  assistant?: AssistantSettings;
}): AssistantSettings {
  return settings.assistant ?? DEFAULT_ASSISTANT_SETTINGS;
}

export function withAssistantPatch(
  current: AssistantSettings,
  patch: AssistantSettingsPatch,
): AssistantSettings {
  return assistantSettingsObjectSchema.parse({ ...current, ...patch });
}

export function speaksAloud(
  settings: Pick<AssistantSettings, 'voiceOn' | 'speechVolume'>,
): boolean {
  return settings.voiceOn && settings.speechVolume > 0;
}

export function phraseWithName(template: string, name: string): string {
  return template.replaceAll(ASSISTANT_NAME_PLACEHOLDER, name).replace(/\s+/gu, ' ').trim();
}

export function wakePhrasesOf(settings: Pick<AssistantSettings, 'name' | 'wakePhrases'>): string[] {
  return settings.wakePhrases.map((template) => phraseWithName(template, settings.name));
}

export const ASSISTANT_STATES = [
  'idle',
  'listening',
  'thinking',
  'speaking',
  'waiting',
  'muted',
  'handed_over',
  'unavailable',
] as const;
export const assistantStateSchema = z.enum(ASSISTANT_STATES);
export type AssistantState = z.infer<typeof assistantStateSchema>;

export const VOICE_PROBLEMS = [
  'voice_starting',
  'helper_missing',
  'voice_environment_missing',
  'models_missing',
  'voice_start_failed',
  'microphone_silent',
  'microphone_permission',
  'microphone_permission_pending',
] as const;
export type VoiceProblem = (typeof VOICE_PROBLEMS)[number];

export const UNAVAILABLE_REASONS = ['no_voice_pipeline', 'no_brain', ...VOICE_PROBLEMS] as const;
export const unavailableReasonSchema = z.enum(UNAVAILABLE_REASONS);
export type UnavailableReason = z.infer<typeof unavailableReasonSchema>;

export const TALK_MODES = ['none', 'hold', 'tap'] as const;
export const CONVERSATION_STATES = ['asleep', 'open'] as const;
export const WINDOW_MODES = ['widget', 'window'] as const;

export const pendingRequestSchema = z.object({
  id: z.string().min(1),
  text: z.string(),
  sendsAt: z.iso.datetime(),
});
export type PendingRequest = z.infer<typeof pendingRequestSchema>;

export const assistantStatusSchema = z.object({
  assistantId: z.string().default(ROOT_ASSISTANT_ID),
  state: assistantStateSchema,
  conversation: z.enum(CONVERSATION_STATES).default('asleep'),
  conversationTitle: z.string().nullable().default(null),
  model: z.string().default(''),
  effort: z.enum(EFFORT_LEVELS).nullable().default(null),
  reason: unavailableReasonSchema.nullable(),
  muted: z.boolean(),
  microphoneOpen: z.boolean(),
  hearingWhileThinking: z.boolean().default(false),
  rootTurnRunning: z.boolean().default(false),
  microphoneTakenBy: z.string().nullable(),
  outsideListeningHours: z.boolean(),
  ducked: z.boolean(),
  talk: z.enum(TALK_MODES),
  dictatingFor: z.string().nullable(),
  handedOverTo: z.string().nullable(),
  autonomy: z.enum(ASSISTANT_AUTONOMY_MODES).default('auto'),
  terminalPermissionMode: z.string().nullable().default(null),
  projectConversation: projectConversationSchema.nullable().default(null),
  pendingRequest: pendingRequestSchema.nullable().default(null),
  window: z.object({
    available: z.boolean(),
    visible: z.boolean(),
    seen: z.boolean().default(true),
    mode: z.enum(WINDOW_MODES).default('widget'),
    fullScreen: z.boolean().default(false),
    size: z.object({ width: z.number(), height: z.number() }).nullable().default(null),
    clicksPass: z.boolean().default(false),
  }),
});
export type AssistantStatus = z.infer<typeof assistantStatusSchema>;
export type AssistantWindowStatus = AssistantStatus['window'];

export const NO_WINDOW: AssistantWindowStatus = {
  available: false,
  visible: false,
  seen: false,
  mode: 'widget',
  fullScreen: false,
  size: null,
  clicksPass: false,
};

export const STARTING_ASSISTANT_STATUS: AssistantStatus = {
  assistantId: ROOT_ASSISTANT_ID,
  state: 'unavailable',
  conversation: 'asleep',
  conversationTitle: null,
  model: '',
  effort: null,
  reason: 'no_voice_pipeline',
  muted: false,
  microphoneOpen: false,
  hearingWhileThinking: false,
  rootTurnRunning: false,
  microphoneTakenBy: null,
  outsideListeningHours: false,
  ducked: false,
  talk: 'none',
  dictatingFor: null,
  handedOverTo: null,
  autonomy: 'auto',
  terminalPermissionMode: null,
  projectConversation: null,
  pendingRequest: null,
  window: NO_WINDOW,
};

export const CAPTION_OUTCOMES = ['open', 'done', 'failed', 'canceled'] as const;

export const assistantCaptionSchema = z.object({
  id: z.string(),
  assistantId: z.string().default(ROOT_ASSISTANT_ID),
  role: z.enum(['person', 'assistant']),
  text: z.string(),
  at: z.string(),
  voiced: z.number().int().nonnegative(),
  cut: z.boolean(),
  outcome: z.enum(CAPTION_OUTCOMES),
});
export type AssistantCaption = z.infer<typeof assistantCaptionSchema>;

export const PERSONA_PROBLEMS = [
  'no_header',
  'unclosed_header',
  'not_a_setting',
  'unknown_setting',
  'repeated_setting',
  'not_a_number',
  'out_of_range',
  'missing_setting',
  'not_a_choice',
  'unreadable',
] as const;
export type PersonaProblemKind = (typeof PERSONA_PROBLEMS)[number];

export const personaProblemSchema = z.object({
  line: z.number().int().nonnegative(),
  problem: z.enum(PERSONA_PROBLEMS),
  setting: z.string().nullable(),
});
export type PersonaProblem = z.infer<typeof personaProblemSchema>;

export const assistantIdentitySchema = z.object({
  name: z.string().optional(),
  wakePhrases: z.array(z.string()).optional(),
  voice: z.string().optional(),
  color: z.string().optional(),
  model: z.string().optional(),
  conversation: z.string().optional(),
  runs: z.enum(['service', 'terminal']).optional(),
});
export type AssistantIdentity = z.infer<typeof assistantIdentitySchema>;

export function settingsWithIdentity(
  settings: AssistantSettings,
  identity: AssistantIdentity,
): AssistantSettings {
  return {
    ...settings,
    ...(identity.name === undefined ? {} : { name: identity.name }),
    ...(identity.wakePhrases === undefined ? {} : { wakePhrases: identity.wakePhrases }),
    ...(identity.voice === undefined ? {} : { voice: identity.voice }),
    ...(identity.color === undefined ? {} : { color: identity.color }),
    ...(identity.model === undefined ? {} : { model: identity.model }),
  };
}

export const projectVoiceSchema = z.object({
  folder: z.string().min(1),
  voice: z.string().min(1),
});
export type ProjectVoice = z.infer<typeof projectVoiceSchema>;

export function settingsWithProjectVoice(
  settings: AssistantSettings,
  projectVoice: ProjectVoice | null,
): AssistantSettings {
  return projectVoice === null ? settings : { ...settings, voice: projectVoice.voice };
}

export const personaViewSchema = z.object({
  path: z.string(),
  honesty: z.number().int().min(0).max(100),
  humor: z.number().int().min(0).max(100),
  loadedAt: z.string(),
  problem: personaProblemSchema.nullable(),
  identity: assistantIdentitySchema.default({}),
});
export type PersonaView = z.infer<typeof personaViewSchema>;

export const folderAssistantSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  folder: z.string().min(1),
});
export type FolderAssistant = z.infer<typeof folderAssistantSchema>;

const faceFolder = z.string().min(1).optional();

export const assistantEventPayloadSchemas = {
  'assistant.status_changed': z.object({ status: assistantStatusSchema, folder: faceFolder }),
  'assistant.caption': z.object({ caption: assistantCaptionSchema, folder: faceFolder }),
  'assistant.front_window_changed': z.object({ folder: z.string().min(1).nullable() }),
  'assistant.persona_loaded': z.object({ persona: personaViewSchema }),
  'assistant.dictation_heard': z.object({
    sessionId: z.string(),
    utteranceId: z.string(),
    text: z.string(),
  }),
  'assistant.conversation_chosen': z.object({
    folder: z.string().min(1),
    sessionId: z.string().min(1).nullable(),
  }),
  'assistant.project_voice_changed': z.object({
    projectVoice: projectVoiceSchema.nullable(),
    folder: faceFolder,
  }),
  'assistant.audio_devices_changed': z.object({
    audioDevices: assistantAudioDevicesSchema.nullable(),
  }),
  'assistant.attachments_changed': z.object({
    attachments: z.array(attachedImageSchema),
    folder: faceFolder,
  }),
} as const;

export const ASSISTANT_MODES = ['scripted', 'native'] as const;
export type AssistantMode = (typeof ASSISTANT_MODES)[number];

export const windowFaceSchema = z.object({
  status: assistantStatusSchema,
  captions: z.array(assistantCaptionSchema),
  projectVoice: projectVoiceSchema.nullable().default(null),
  attachments: z.array(attachedImageSchema).optional(),
});
export type WindowFace = z.infer<typeof windowFaceSchema>;

export const assistantViewSchema = z.object({
  status: assistantStatusSchema,
  captions: z.array(assistantCaptionSchema),
  persona: personaViewSchema.nullable(),
  items: z.array(proposalItemSchema),
  projectVoice: projectVoiceSchema.nullable().default(null),
  audioDevices: assistantAudioDevicesSchema.nullable().default(null),
  front: z.string().nullable().default(null),
  windows: z.record(z.string(), windowFaceSchema).default({}),
  attachments: z.array(attachedImageSchema).optional(),
});
export type AssistantView = z.infer<typeof assistantViewSchema>;

export const assistantSnapshotSchema = z.object({
  mode: z.enum(ASSISTANT_MODES),
  settings: assistantSettingsSchema,
  wakePhrases: z.array(z.string()),
  view: assistantViewSchema,
});
export type AssistantSnapshot = z.infer<typeof assistantSnapshotSchema>;

export const TALK_ACTIONS = ['press', 'release', 'tap'] as const;
export const talkBodySchema = z.object({ action: z.enum(TALK_ACTIONS) });
export type TalkBody = z.infer<typeof talkBodySchema>;
export type TalkAction = TalkBody['action'];

export const muteBodySchema = z.object({ muted: z.boolean() });
export type MuteBody = z.infer<typeof muteBodySchema>;

export const ASSISTANT_WAKE_DIAGNOSTICS_ROUTE = '/api/assistant/wake-diagnostics';
export const wakeDiagnosticsBodySchema = z.object({ on: z.boolean() });

export const WINDOW_ACTIONS = ['open_in_claude_code'] as const;
export type WindowAction = (typeof WINDOW_ACTIONS)[number];
export const WINDOW_ACTION_PARAMETER = 'action';

export const windowBodySchema = z.object({
  visible: z.boolean(),
  format: z.enum(['widget', 'window']).optional(),
  action: z.enum(WINDOW_ACTIONS).optional(),
});
export type WindowBody = z.infer<typeof windowBodySchema>;

export const windowFoldersBodySchema = z.object({
  folders: z.array(z.string().min(1)),
  sessionId: z.string().min(1).nullable().default(null),
});
export type WindowFoldersBody = z.infer<typeof windowFoldersBodySchema>;

export const windowFaceBodySchema = z.object({ folder: z.string().min(1) });
export type WindowFaceBody = z.infer<typeof windowFaceBodySchema>;

export const assistantsResponseSchema = z.object({ assistants: z.array(folderAssistantSchema) });
export type AssistantsResponse = z.infer<typeof assistantsResponseSchema>;

export const identityPatchSchema = assistantSettingsObjectSchema
  .pick({ name: true, wakePhrases: true, voice: true, color: true, model: true })
  .partial();
export type IdentityPatch = z.infer<typeof identityPatchSchema>;

export const announceBodySchema = z.object({
  text: z.string().trim().min(1).max(ANNOUNCEMENT_LENGTH),
  voice: z.string().min(1).optional(),
});
export type AnnounceBody = z.infer<typeof announceBodySchema>;

export const assistantConversationChoiceSchema = z.object({
  sessionId: z.string().min(1).nullable(),
});
const MODEL_NAME = /^[\w.[\]-]+$/u;
export const ASSISTANT_PROJECT_OPTIONS_ROUTE = '/api/assistant/project-conversation/options';
export const projectOptionsBodySchema = z
  .object({
    model: z.string().trim().regex(MODEL_NAME).max(100).optional(),
    effort: z.enum(EFFORT_LEVELS).optional(),
  })
  .refine((body) => body.model !== undefined || body.effort !== undefined, {
    error: 'a model or an effort is needed',
  });
export type ProjectOptionsBody = z.infer<typeof projectOptionsBodySchema>;

export const projectConversationChoiceSchema = z.object({
  project: z.object({
    sessionId: z.string().min(1).nullable(),
    reopen: z.boolean().optional(),
  }),
});
export const conversationChoiceBodySchema = z.union([
  projectConversationChoiceSchema,
  assistantConversationChoiceSchema,
]);
export type ConversationChoiceBody = z.infer<typeof conversationChoiceBodySchema>;

export const PROJECT_SESSION_PLACES = ['vscode', 'elsewhere', 'history'] as const;
export const projectSessionSchema = z.object({
  sessionId: z.string().min(1),
  title: z.string().nullable(),
  lastActivityAt: z.string(),
  place: z.enum(PROJECT_SESSION_PLACES),
});
export type ProjectSession = z.infer<typeof projectSessionSchema>;

export const projectConversationsSchema = z.object({
  folder: z.string(),
  attached: projectConversationSchema.nullable(),
  sessions: z.array(projectSessionSchema),
});
export type ProjectConversations = z.infer<typeof projectConversationsSchema>;

export const pastConversationSchema = z.object({
  sessionId: z.string().min(1),
  startedAt: z.string(),
});
export type PastConversation = z.infer<typeof pastConversationSchema>;

export const assistantConversationsSchema = z.object({
  folder: z.string(),
  chosen: z.object({ sessionId: z.string().nullable() }).nullable(),
  current: z.string().nullable(),
  conversations: z.array(pastConversationSchema),
  project: projectConversationsSchema.optional(),
  opened: openedConversationSchema.nullable().optional(),
});
export type AssistantConversations = z.infer<typeof assistantConversationsSchema>;

export const dictateBodySchema = z.object({
  sessionId: z.string().min(1),
  action: z.enum(TALK_ACTIONS),
});
export type DictateBody = z.infer<typeof dictateBodySchema>;

export type ItemDecision = ItemAnswerBody['decision'];

export const restoredPersonaSchema = z.object({ path: z.string(), backup: z.string().nullable() });
export type RestoredPersona = z.infer<typeof restoredPersonaSchema>;

const SIMULATED_DURATION_MS = 1000 * 30; // 30 s
const simulatedDurationSchema = z.number().int().min(0).max(SIMULATED_DURATION_MS).optional();

export const simulateBodySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('wake'), phrase: z.string().min(1).max(PHRASE_LENGTH).optional() }),
  z.object({
    kind: z.literal('say'),
    text: z.string().min(1).max(SETTING_TEXT_LENGTH),
    durationMs: simulatedDurationSchema,
  }),
  z.object({ kind: z.literal('noise'), durationMs: simulatedDurationSchema }),
  z.object({
    kind: z.literal('microphone_taken'),
    by: z.string().min(1).max(PHRASE_LENGTH),
  }),
  z.object({ kind: z.literal('microphone_released') }),
  z.object({ kind: z.literal('key'), pressed: z.boolean() }),
  z.object({
    kind: z.literal('propose'),
    summary: z.string().min(1).max(SETTING_TEXT_LENGTH),
    gateClass: z.enum(['authorize', 'screen_only']),
    setting: z
      .object({ key: z.string().min(1), before: z.json(), after: z.json() })
      .nullable()
      .optional(),
  }),
  z.object({ kind: z.literal('hand_over'), terminalId: z.string().min(1).nullable() }),
  z.object({ kind: z.literal('helper'), installed: z.boolean() }),
  z.object({
    kind: z.literal('audio_devices'),
    audioDevices: assistantAudioDevicesSchema.nullable(),
  }),
  z.object({
    kind: z.literal('pending_request'),
    text: z
      .string()
      .trim()
      .min(1)
      .max(PHRASE_LENGTH * 4),
  }),
  z.object({ kind: z.literal('command'), command: assistantCommandSchema }),
  z.object({
    kind: z.literal('terminal_wait'),
    waitingFor: waitKindSchema.nullable(),
    outcome: z.enum(WAIT_OUTCOMES).optional(),
  }),
]);
export type SimulateBody = z.infer<typeof simulateBodySchema>;

export const simulatedAnswerSchema = z.object({ heard: z.boolean() });
export type SimulatedAnswer = z.infer<typeof simulatedAnswerSchema>;

export const LEVELS_BAND_COUNT = 24;

const levelsBandsSchema = z
  .array(z.number().min(0).max(1))
  .refine((bands) => bands.length === 0 || bands.length === LEVELS_BAND_COUNT, {
    error: `bands are empty or exactly ${String(LEVELS_BAND_COUNT)}`,
  });

export const levelsFrameSchema = z.object({
  input: z.number().min(0).max(1),
  output: z.number().min(0).max(1),
  inputBands: levelsBandsSchema.optional(),
  outputBands: levelsBandsSchema.optional(),
  at: z.number(),
});
export type LevelsFrame = z.infer<typeof levelsFrameSchema>;
export type SoundLevels = Omit<LevelsFrame, 'at'>;
