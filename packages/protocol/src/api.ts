import { z } from 'zod';
import { assistantSettingsPatchSchema } from './assistant.ts';
import { workspaceSettingsSchema } from './model.ts';

export const API_PREFIX = '/api';
export const EVENTS_SOCKET_PATH = '/api/events';
export const SESSION_COOKIE = 'crowd_control_session';
export const TOKEN_HEADER = 'authorization';
export const TOKEN_SCHEME = 'Bearer';
export const EVENTS_TICKET_ROUTE = '/api/events/ticket';
export const EVENTS_TICKET_PARAMETER = 'ticket';
export const EVENTS_TICKET_LIFE_MS = 1000 * 30; // 30 s
export const WEBVIEW_FRAME_ANCESTOR = 'vscode-webview:';
export const VSCODE_WORKBENCH_FRAME_ANCESTOR = 'vscode-file://vscode-app';

export const eventsTicketSchema = z.object({ ticket: z.string(), expiresAt: z.string() });
export type EventsTicket = z.infer<typeof eventsTicketSchema>;

export const registerProjectBodySchema = z.object({
  path: z.string().min(1),
  name: z.string().min(1).optional(),
});
export type RegisterProjectBody = z.infer<typeof registerProjectBodySchema>;

export const settingsBodySchema = workspaceSettingsSchema
  .omit({ skillsPython: true, projectsFolder: true })
  .partial()
  .extend({ assistant: assistantSettingsPatchSchema.optional() });
export type SettingsBody = z.infer<typeof settingsBodySchema>;

export const savedSettingsSchema = z.object({
  settings: workspaceSettingsSchema,
  lastEventId: z.number(),
});
export type SavedSettings = z.infer<typeof savedSettingsSchema>;

export const directoryListingSchema = z.object({
  path: z.string(),
  parent: z.string().nullable(),
  entries: z.array(z.object({ name: z.string(), path: z.string(), hasClaudeConfig: z.boolean() })),
});
export type DirectoryListing = z.infer<typeof directoryListingSchema>;

export const serverInfoSchema = z.object({
  protocolVersion: z.number(),
  lastEventId: z.number(),
  webBuildId: z.string().nullable().optional(),
});
export type ServerInfo = z.infer<typeof serverInfoSchema>;

export const errorResponseSchema = z.object({ error: z.string(), message: z.string() });
export type ErrorResponse = z.infer<typeof errorResponseSchema>;
