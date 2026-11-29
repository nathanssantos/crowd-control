import { z } from 'zod';

export const PROBLEM_ID = /^P\d+$/u;
export const ATTEMPT_ID = /^P\d+\.\d+$/u;
const COMMIT = /^[0-9a-f]{7,40}$/u;
const SHA256 = /^[0-9a-f]{64}$/u;

const text = z.string().trim().min(1);
const date = z.iso.date();
const problemId = z.string().regex(PROBLEM_ID);
const attemptId = z.string().regex(ATTEMPT_ID);
const notes = z.array(text);

export const attemptSchema = z.strictObject({
  id: attemptId,
  at: date,
  commit: z.string().regex(COMMIT).nullable(),
  what: text,
  files: z.array(text).min(1),
  domain: z.strictObject({ model: text, setting: text }),
  predicted: notes,
  fixed: notes.nullable(),
  missed: notes.nullable(),
  measured: text.nullable(),
  passed: z.number().int().nonnegative().optional(),
  total: z.number().int().positive().optional(),
  accepted: z.boolean(),
  replacedBy: attemptId.optional(),
});
export type Attempt = z.infer<typeof attemptSchema>;

export const problemSchema = z.strictObject({
  id: problemId,
  name: text,
  openedAt: date,
  evidence: z.array(text).min(1),
  attempts: z.array(attemptSchema).min(1),
});
export type Problem = z.infer<typeof problemSchema>;

export const coverageSchema = z.strictObject({
  sha256: z.string().regex(SHA256),
  attempt: attemptId,
});

export const harnessMemorySchema = z.strictObject({
  version: z.literal(1),
  harness: z.array(text).min(1),
  nextId: z.number().int().positive(),
  aliases: z.record(problemId, problemId),
  covered: z.record(text, coverageSchema),
  problems: z.array(problemSchema),
});
export type HarnessMemory = z.infer<typeof harnessMemorySchema>;
