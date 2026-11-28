import { z } from 'zod';
import { DEFAULT_ASSISTANT_VALUES } from './assistant-defaults.ts';

export const ASSISTANT_NAME_PLACEHOLDER = '{nome}';
export const ASSISTANT_ROUTE = '/api/assistant';
export const ASSISTANT_LEVELS_SOCKET_PATH = '/api/assistant/levels';
export const ASSISTANT_CAPTIONS_KEPT = 30;

const ASSISTANT_NAME_LENGTH = 40;
const PHRASE_LENGTH = 60;
const MOST_PHRASES = 8;
const SETTING_TEXT_LENGTH = 200;
const LAST_WEEKDAY = 6;

const clockTimeSchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u);
const phraseSchema = z.string().trim().min(1).max(PHRASE_LENGTH);

export const listeningHoursSchema = z.object({
  enabled: z.boolean(),
  start: clockTimeSchema,
  end: clockTimeSchema,
  days: z.array(z.number().int().min(0).max(LAST_WEEKDAY)),
});
export type ListeningHours = z.infer<typeof listeningHoursSchema>;

export const ASSISTANT_SPEECH_MODES = ['voice', 'silent'] as const;
export const assistantSpeechSchema = z.enum(ASSISTANT_SPEECH_MODES);
export type AssistantSpeech = z.infer<typeof assistantSpeechSchema>;

export const assistantSettingsSchema = z.object({
  name: z.string().trim().min(1).max(ASSISTANT_NAME_LENGTH),
  wakeByVoice: z.boolean(),
  wakePhrases: z.array(phraseSchema).min(1).max(MOST_PHRASES),
  stopPhrases: z.array(phraseSchema).max(MOST_PHRASES),
  personaPath: z.string().trim().min(1).max(SETTING_TEXT_LENGTH).nullable(),
  model: z.string().trim().min(1).max(PHRASE_LENGTH),
  voice: z.string().trim().min(1).max(PHRASE_LENGTH),
  speech: assistantSpeechSchema,
  listeningHours: listeningHoursSchema,
});
export type AssistantSettings = z.infer<typeof assistantSettingsSchema>;

export const assistantSettingsPatchSchema = assistantSettingsSchema.partial();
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
  return assistantSettingsSchema.parse({ ...current, ...patch });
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
  'unavailable',
] as const;
export const assistantStateSchema = z.enum(ASSISTANT_STATES);
export type AssistantState = z.infer<typeof assistantStateSchema>;

export const UNAVAILABLE_REASONS = ['no_voice_pipeline', 'no_brain'] as const;
export const unavailableReasonSchema = z.enum(UNAVAILABLE_REASONS);
export type UnavailableReason = z.infer<typeof unavailableReasonSchema>;

export const TALK_MODES = ['none', 'hold', 'tap'] as const;

export const assistantStatusSchema = z.object({
  state: assistantStateSchema,
  reason: unavailableReasonSchema.nullable(),
  muted: z.boolean(),
  microphoneOpen: z.boolean(),
  microphoneTakenBy: z.string().nullable(),
  outsideListeningHours: z.boolean(),
  ducked: z.boolean(),
  talk: z.enum(TALK_MODES),
});
export type AssistantStatus = z.infer<typeof assistantStatusSchema>;

export const STARTING_ASSISTANT_STATUS: AssistantStatus = {
  state: 'unavailable',
  reason: 'no_voice_pipeline',
  muted: false,
  microphoneOpen: false,
  microphoneTakenBy: null,
  outsideListeningHours: false,
  ducked: false,
  talk: 'none',
};

export const CAPTION_OUTCOMES = ['open', 'done', 'failed', 'canceled'] as const;

export const assistantCaptionSchema = z.object({
  id: z.string(),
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
  'unreadable',
] as const;
export type PersonaProblemKind = (typeof PERSONA_PROBLEMS)[number];

export const personaProblemSchema = z.object({
  line: z.number().int().nonnegative(),
  problem: z.enum(PERSONA_PROBLEMS),
  setting: z.string().nullable(),
});
export type PersonaProblem = z.infer<typeof personaProblemSchema>;

export const personaViewSchema = z.object({
  path: z.string(),
  honesty: z.number().int().min(0).max(100),
  humor: z.number().int().min(0).max(100),
  loadedAt: z.string(),
  problem: personaProblemSchema.nullable(),
});
export type PersonaView = z.infer<typeof personaViewSchema>;

export const assistantEventPayloadSchemas = {
  'assistant.status_changed': z.object({ status: assistantStatusSchema }),
  'assistant.caption': z.object({ caption: assistantCaptionSchema }),
  'assistant.persona_loaded': z.object({ persona: personaViewSchema }),
} as const;

export const ASSISTANT_MODES = ['scripted', 'native'] as const;
export type AssistantMode = (typeof ASSISTANT_MODES)[number];

export const assistantViewSchema = z.object({
  status: assistantStatusSchema,
  captions: z.array(assistantCaptionSchema),
  persona: personaViewSchema.nullable(),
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
]);
export type SimulateBody = z.infer<typeof simulateBodySchema>;

export const simulatedAnswerSchema = z.object({ heard: z.boolean() });
export type SimulatedAnswer = z.infer<typeof simulatedAnswerSchema>;

export const levelsFrameSchema = z.object({
  input: z.number().min(0).max(1),
  output: z.number().min(0).max(1),
  at: z.number(),
});
export type LevelsFrame = z.infer<typeof levelsFrameSchema>;
