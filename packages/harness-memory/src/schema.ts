import { z } from 'zod';

export const CAUSE_ID = /^P\d+$/u;
export const RECORD_ID = /^P\d+\.\d+$/u;
const COMMIT = /^[0-9a-f]{7,40}$/u;
const SHA256 = /^[0-9a-f]{64}$/u;
const PATH_KEY = /^[a-z]+$/u;

export const LIMITS = { rootCause: 80, line: 90 } as const;
export const UNTESTED = 'untested';

const text = z.string().trim().min(1);
const recordId = z.string().regex(RECORD_ID);

export const recordSchema = z.strictObject({
  id: recordId,
  rationale: text,
  predicted: text,
  observed: text.nullable(),
  model: text,
  domain: text,
  files: z.array(text),
  commit: z.string().regex(COMMIT).nullable(),
  kept: z.union([z.boolean(), recordId]),
});
export type SimRecord = z.infer<typeof recordSchema>;

export const causeSchema = z.strictObject({
  id: z.string().regex(CAUSE_ID),
  rootCause: text,
  records: z.array(recordSchema).min(1),
});
export type Cause = z.infer<typeof causeSchema>;

export const harnessMemorySchema = z.strictObject({
  version: z.literal(3),
  harness: z.array(text).min(1),
  sessions: z.record(text, text),
  models: z.array(text).min(1),
  domains: z.array(text).min(1),
  paths: z.record(z.string().regex(PATH_KEY), text),
  nextId: z.number().int().positive(),
  aliases: z.record(z.string().regex(CAUSE_ID), z.string().regex(CAUSE_ID)),
  covered: z.record(text, z.strictObject({ sha256: z.string().regex(SHA256), record: recordId })),
  causes: z.array(causeSchema),
});
export type HarnessMemory = z.infer<typeof harnessMemorySchema>;
