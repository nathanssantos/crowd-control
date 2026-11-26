import { z } from 'zod';
import { CARD_KEY_PATTERN, loggedHoursSchema, trackedHoursSchema } from './board.ts';

export const LONGEST_HOURS_DESCRIPTION = 2000;
export const MOST_HOURS_IN_AN_ENTRY = 24;
export const ENTRY_START_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
export const TIME_ENTRY_ID_PATTERN = CARD_KEY_PATTERN;

export const hoursCardSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.string().nullable(),
  url: z.string().nullable(),
});
export type HoursCard = z.infer<typeof hoursCardSchema>;

export const hoursCardsResponseSchema = z.object({
  available: z.boolean(),
  suggested: z.string().nullable(),
  cards: z.array(hoursCardSchema),
  workedMinutes: z.number(),
  workedSince: z.string().nullable(),
  problem: z.string().nullable(),
});
export type HoursCardsResponse = z.infer<typeof hoursCardsResponseSchema>;

export const hoursEntryBodySchema = z.object({
  hoursCard: z.string().regex(CARD_KEY_PATTERN),
  hours: z.number().positive().max(MOST_HOURS_IN_AN_ENTRY),
  description: z.string().trim().min(1).max(LONGEST_HOURS_DESCRIPTION),
  start: z.string().regex(ENTRY_START_PATTERN).nullable(),
});
export type HoursEntryBody = z.infer<typeof hoursEntryBodySchema>;

export const hoursPreviewSchema = z.object({
  previewId: z.string(),
  hoursCard: z.string(),
  hours: z.number(),
  description: z.string(),
  start: z.string().nullable(),
  alreadyLogged: z.array(trackedHoursSchema),
  canDelete: z.boolean(),
});
export type HoursPreview = z.infer<typeof hoursPreviewSchema>;

export const logHoursBodySchema = hoursEntryBodySchema.extend({ previewId: z.string().min(1) });
export type LogHoursBody = z.infer<typeof logHoursBodySchema>;

export const hoursLoggedSchema = z.object({
  logged: z.boolean(),
  entry: loggedHoursSchema.nullable(),
});
export type HoursLogged = z.infer<typeof hoursLoggedSchema>;

export const hoursLoggedEventSchema = z.object({
  projectId: z.string(),
  cardKey: z.string(),
  hoursCard: z.string(),
  hours: z.number(),
  description: z.string(),
  logged: z.boolean(),
});
export type HoursLoggedEvent = z.infer<typeof hoursLoggedEventSchema>;

export const hoursDeletionBodySchema = z.object({
  hoursCard: z.string().regex(CARD_KEY_PATTERN),
});
export type HoursDeletionBody = z.infer<typeof hoursDeletionBodySchema>;

export const hoursDeletionPreviewSchema = z.object({
  previewId: z.string(),
  hoursCard: z.string(),
  entry: trackedHoursSchema,
});
export type HoursDeletionPreview = z.infer<typeof hoursDeletionPreviewSchema>;

export const deleteHoursBodySchema = z.object({ previewId: z.string().min(1) });
export type DeleteHoursBody = z.infer<typeof deleteHoursBodySchema>;

export const hoursDeletedSchema = z.object({
  deleted: z.boolean(),
  entry: trackedHoursSchema,
});
export type HoursDeleted = z.infer<typeof hoursDeletedSchema>;

export const hoursDeletedEventSchema = hoursLoggedEventSchema.omit({ logged: true }).extend({
  entryId: z.string(),
  at: z.string().nullable(),
  deleted: z.boolean(),
});
export type HoursDeletedEvent = z.infer<typeof hoursDeletedEventSchema>;
