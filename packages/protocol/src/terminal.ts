import { z } from 'zod';

export const TERMINALS_ROUTE = '/api/terminals';

export const terminalPurposeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('account_login'), accountId: z.string().min(1) }),
  z.object({
    kind: z.literal('setup_fix'),
    projectId: z.string().min(1),
    item: z.string().min(1),
  }),
  z.object({ kind: z.literal('assistant_conversation') }),
  z.object({
    kind: z.literal('project_conversation'),
    folder: z.string().min(1),
    sessionId: z.string().min(1).nullable(),
  }),
]);
export type TerminalPurpose = z.infer<typeof terminalPurposeSchema>;

export const openTerminalBodySchema = z.object({ purpose: terminalPurposeSchema });
export type OpenTerminalBody = z.infer<typeof openTerminalBodySchema>;

export const openedTerminalSchema = z.object({
  terminalId: z.string(),
  command: z.string(),
  directory: z.string(),
});
export type OpenedTerminal = z.infer<typeof openedTerminalSchema>;

export const terminalEndSchema = z.enum([
  'exited',
  'panel_closed',
  'service_stopped',
  'never_fetched',
]);
export type TerminalEnd = z.infer<typeof terminalEndSchema>;

export const closeTerminalBodySchema = z.discriminatedUnion('end', [
  z.object({ end: z.literal('exited'), exitCode: z.number().int().nullable() }),
  z.object({ end: z.literal('panel_closed') }),
]);
export type CloseTerminalBody = z.infer<typeof closeTerminalBodySchema>;

export const terminalOpeningSchema = z.object({
  terminalId: z.string(),
  purpose: terminalPurposeSchema,
  command: z.string(),
  directory: z.string(),
  openedAt: z.string(),
  end: terminalEndSchema.nullable(),
  exitCode: z.number().nullable(),
  endedAt: z.string().nullable(),
});
export type TerminalOpening = z.infer<typeof terminalOpeningSchema>;

export const terminalOpeningsSchema = z.object({ openings: z.array(terminalOpeningSchema) });
export type TerminalOpenings = z.infer<typeof terminalOpeningsSchema>;
