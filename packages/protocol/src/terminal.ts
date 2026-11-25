import { z } from 'zod';

export const TERMINALS_ROUTE = '/api/terminals';
export const TERMINAL_MAX_COLUMNS = 500;
export const TERMINAL_MAX_ROWS = 200;
export const TERMINAL_MAX_INPUT = 64 * 1024; // 64 KB

export function terminalSocketPath(terminalId: string): string {
  return `${TERMINALS_ROUTE}/${encodeURIComponent(terminalId)}/socket`;
}

export const terminalPurposeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('account_login'), accountId: z.string().min(1) }),
  z.object({
    kind: z.literal('setup_fix'),
    projectId: z.string().min(1),
    item: z.string().min(1),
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

export const terminalSizeSchema = z.object({
  columns: z.coerce.number().int().min(1).max(TERMINAL_MAX_COLUMNS),
  rows: z.coerce.number().int().min(1).max(TERMINAL_MAX_ROWS),
});
export type TerminalSize = z.infer<typeof terminalSizeSchema>;

export const terminalClientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('input'), data: z.string().max(TERMINAL_MAX_INPUT) }),
  z.object({ type: z.literal('resize'), size: terminalSizeSchema }),
]);
export type TerminalClientMessage = z.infer<typeof terminalClientMessageSchema>;

export const terminalServerMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('output'), data: z.string() }),
  z.object({ type: z.literal('exit'), exitCode: z.number().nullable() }),
]);
export type TerminalServerMessage = z.infer<typeof terminalServerMessageSchema>;

export const terminalEndSchema = z.enum(['exited', 'panel_closed', 'service_stopped']);
export type TerminalEnd = z.infer<typeof terminalEndSchema>;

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
