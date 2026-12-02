import { z } from 'zod';

const epochMs = z.number();

const INSTALL_FAILURE_REASONS = ['tls', 'checksum', 'network'] as const;
export type InstallFailureReason = (typeof INSTALL_FAILURE_REASONS)[number];

const WAKE_OUTCOMES = ['woke', 'noWakePhrase', 'tooLittleVoice'] as const;
export type WakeOutcome = (typeof WAKE_OUTCOMES)[number];

const speechEvidenceSchema = z.object({
  voicedFrames: z.number(),
  speechProbability: z.number(),
  levelDb: z.number().nullable(),
  floorDb: z.number().nullable(),
  snrDb: z.number().nullable(),
});
export type SpeechEvidence = z.infer<typeof speechEvidenceSchema>;

const utteranceSourceSchema = z.enum(['wake', 'followUp', 'pushToTalk']);

const voiceEventSchemas = {
  'audio.capture': z.object({ connected: z.boolean() }),
  wake: z.object({
    phrase: z.string(),
    audioEndAt: epochMs.optional(),
    text: z.string().optional(),
    confidence: z.number().optional(),
    utteranceId: z.string().nullable().optional(),
  }),
  'speech.overAssistant': z.object({ speechId: z.string(), audioAt: epochMs }),
  'speech.started': z.object({ audioAt: epochMs, overAssistant: z.boolean() }),
  'speech.ended': z.object({ audioStartAt: epochMs, audioEndAt: epochMs }),
  utterance: z.object({
    id: z.string(),
    text: z.string(),
    source: utteranceSourceSchema,
    audioStartAt: epochMs,
    audioEndAt: epochMs,
    overlappedOwnSpeech: z.boolean(),
    rawText: z.string().optional(),
    corrections: z
      .array(z.object({ heard: z.string(), term: z.string(), rule: z.string().optional() }))
      .optional(),
    strippedTailCharacters: z.number().int().nonnegative().optional(),
    evidence: speechEvidenceSchema.optional(),
  }),
  'utterance.dropped': z.object({
    id: z.string(),
    reason: z.string(),
    source: utteranceSourceSchema.optional(),
    rawText: z.string().optional(),
    evidence: speechEvidenceSchema.optional(),
  }),
  'speak.started': z.object({ id: z.string() }),
  'speak.finished': z.object({ id: z.string(), reason: z.enum(['done', 'stopped', 'failed']) }),
  error: z.object({
    code: z.string(),
    message: z.string(),
    speechId: z.string().optional(),
    voice: z.string().optional(),
    tls: z.boolean().optional(),
    reason: z.enum(INSTALL_FAILURE_REASONS).optional(),
  }),
  'voice.installed': z.object({ id: z.string(), sizeBytes: z.number() }),
  'model.state': z.object({ model: z.string(), state: z.string() }),
  'ptt.closed': z.object({ id: z.string(), reason: z.string() }),
  'wake.heard': z.object({
    outcome: z.enum(WAKE_OUTCOMES),
    text: z.string().nullable(),
    lonePhraseText: z.string().nullable(),
    seconds: z.number(),
    audioStartAt: epochMs,
    audioEndAt: epochMs,
  }),
  'wake.diagnostics': z.object({ enabled: z.literal(false) }),
} as const;

export type VoiceEventName = keyof typeof voiceEventSchemas;

export type VoiceProcessEvent = {
  [E in VoiceEventName]: { name: E; at: number; data: z.output<(typeof voiceEventSchemas)[E]> };
}[VoiceEventName];

export type VoiceProcessCommand =
  | 'voice.hello'
  | 'configure'
  | 'wake.set'
  | 'wake.diagnose'
  | 'capture.reset'
  | 'ptt.open'
  | 'ptt.close'
  | 'ptt.cancel'
  | 'speak'
  | 'voices.list'
  | 'voice.install'
  | 'speak.stop'
  | 'playback.timing'
  | 'voice.quit';

const lineId = z.union([z.string(), z.number(), z.null()]);

const responseSchema = z.discriminatedUnion('ok', [
  z.object({ id: lineId, ok: z.literal(true), result: z.unknown() }),
  z.object({
    id: lineId,
    ok: z.literal(false),
    error: z.object({ code: z.string(), message: z.string() }),
  }),
]);

const eventLineSchema = z.object({ event: z.string(), at: epochMs, data: z.unknown() });

export type VoiceInbound =
  | { kind: 'response'; id: string | number | null; result: unknown }
  | { kind: 'failure'; id: string | number | null; code: string; message: string }
  | { kind: 'event'; event: VoiceProcessEvent }
  | { kind: 'ignored'; reason: string };

function isVoiceEventName(name: string): name is VoiceEventName {
  return Object.hasOwn(voiceEventSchemas, name);
}

export function parseVoiceLine(text: string): VoiceInbound {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { kind: 'ignored', reason: 'the line is not JSON' };
  }
  const event = eventLineSchema.safeParse(value);
  if (event.success) {
    const { event: name, at, data } = event.data;
    if (!isVoiceEventName(name)) return { kind: 'ignored', reason: `event '${name}' is not used` };
    const parsed = voiceEventSchemas[name].safeParse(data);
    if (!parsed.success)
      return { kind: 'ignored', reason: `event '${name}' does not match the voice protocol` };
    return { kind: 'event', event: { name, at, data: parsed.data } as VoiceProcessEvent };
  }
  const response = responseSchema.safeParse(value);
  if (!response.success)
    return { kind: 'ignored', reason: 'the line is neither a response nor an event' };
  if (response.data.ok)
    return { kind: 'response', id: response.data.id, result: response.data.result };
  return {
    kind: 'failure',
    id: response.data.id,
    code: response.data.error.code,
    message: response.data.error.message,
  };
}

export const voiceHelloSchema = z.object({
  protocolVersion: z.number(),
  models: z.record(z.string(), z.string()),
  captureConnected: z.boolean(),
  children: z.array(z.object({ model: z.string(), pid: z.number() })).optional(),
  wakeDiagnosticsUntilAt: epochMs.nullable().optional(),
});

export const wakeDiagnoseResultSchema = z.object({
  enabled: z.boolean(),
  untilAt: epochMs.nullable(),
});

export const speakStopSchema = z.object({ stopped: z.array(z.string()) });
