import { z } from 'zod';
import { attachmentUploadSchema, MAX_ATTACHMENTS_PER_REQUEST } from './api.ts';

export const LONGEST_TRIAGE_TEXT = 20_000;
export const TRIAGE_CANDIDATES_HEADER = 'Registered projects:';

export const triageBodySchema = z
  .object({
    text: z.string().max(LONGEST_TRIAGE_TEXT),
    attachments: z.array(attachmentUploadSchema).max(MAX_ATTACHMENTS_PER_REQUEST).default([]),
  })
  .refine((body) => body.text.trim() !== '' || body.attachments.length > 0);
export type TriageBody = z.input<typeof triageBodySchema>;

export const triageAnswerSchema = z.object({
  projectId: z.string().nullable(),
  reason: z.string(),
});
export type TriageAnswer = z.infer<typeof triageAnswerSchema>;

export const triageSuggestionSchema = triageAnswerSchema.extend({
  costUsd: z.number().nullable(),
});
export type TriageSuggestion = z.infer<typeof triageSuggestionSchema>;

export const triageFinishedSchema = z.object({
  projectId: z.string().nullable(),
  costUsd: z.number().nullable(),
  durationMs: z.number(),
});

export function triageCandidateLine(project: { id: string; name: string; path: string }): string {
  return `- id=${project.id} | name=${project.name} | path=${project.path}`;
}

export function parseTriageCandidate(line: string): { id: string; name: string } | null {
  const found = /^- id=(\S+) \| name=(.+?) \| path=/.exec(line);
  return found?.[1] && found[2] ? { id: found[1], name: found[2] } : null;
}
