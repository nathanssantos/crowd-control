import { z } from 'zod';
import {
  attentionResolutionSchema,
  conversationSchema,
  effortLevelSchema,
  engineChoiceSchema,
  engineProfileNameSchema,
  messagePrioritySchema,
  permissionModeSchema,
  requestTargetSchema,
  workspaceSettingsSchema,
} from './model.ts';

export const API_PREFIX = '/api';
export const EVENTS_SOCKET_PATH = '/api/events';
export const SESSION_COOKIE = 'crowd_control_session';

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_ATTACHMENTS_PER_REQUEST = 8;

export const registerProjectBodySchema = z.object({
  path: z.string().min(1),
  name: z.string().min(1).optional(),
});
export type RegisterProjectBody = z.infer<typeof registerProjectBodySchema>;

export const attachmentUploadSchema = z.object({
  name: z.string().min(1),
  mediaType: z.string().min(1),
  dataBase64: z.string().min(1),
});
export type AttachmentUpload = z.infer<typeof attachmentUploadSchema>;

export const createRequestBodySchema = z.object({
  projectId: z.string().min(1),
  text: z.string(),
  target: requestTargetSchema.default({ kind: 'main' }),
  priority: messagePrioritySchema.default('next'),
  profile: engineProfileNameSchema.optional(),
  effort: effortLevelSchema.optional(),
  model: z.string().min(1).optional(),
  attachments: z.array(attachmentUploadSchema).max(MAX_ATTACHMENTS_PER_REQUEST).default([]),
});
export type CreateRequestBody = z.input<typeof createRequestBodySchema>;

export const createRequestResponseSchema = z.object({
  requestId: z.string(),
  sessionId: z.string(),
});
export type CreateRequestResponse = z.infer<typeof createRequestResponseSchema>;

export const resolveAttentionBodySchema = attentionResolutionSchema;
export type ResolveAttentionBody = z.input<typeof resolveAttentionBodySchema>;

export const setPermissionModeBodySchema = z.object({ mode: permissionModeSchema });

export const setEngineBodySchema = z.union([
  z.object({ profile: engineProfileNameSchema }),
  engineChoiceSchema,
]);
export type SetEngineBody = z.infer<typeof setEngineBodySchema>;

export const settingsBodySchema = workspaceSettingsSchema
  .omit({ skillsPython: true, projectsFolder: true })
  .partial();
export type SettingsBody = z.infer<typeof settingsBodySchema>;

export const conversationListSchema = z.object({ conversations: z.array(conversationSchema) });
export type ConversationList = z.infer<typeof conversationListSchema>;

export const adoptConversationBodySchema = z.object({
  claudeSessionId: z.string().min(1),
  mode: z.enum(['continue', 'fork']).default('continue'),
  main: z.boolean().default(true),
});
export type AdoptConversationBody = z.input<typeof adoptConversationBodySchema>;

export const adoptConversationResponseSchema = z.object({ sessionId: z.string() });
export type AdoptConversationResponse = z.infer<typeof adoptConversationResponseSchema>;
export type SetPermissionModeBody = z.infer<typeof setPermissionModeBodySchema>;

export const directoryListingSchema = z.object({
  path: z.string(),
  parent: z.string().nullable(),
  entries: z.array(z.object({ name: z.string(), path: z.string(), hasClaudeConfig: z.boolean() })),
});
export type DirectoryListing = z.infer<typeof directoryListingSchema>;

export const serverInfoSchema = z.object({
  protocolVersion: z.number(),
  claudeCodeVersion: z.string().nullable(),
  lastEventId: z.number(),
  webBuildId: z.string().nullable().optional(),
});
export type ServerInfo = z.infer<typeof serverInfoSchema>;

export const errorResponseSchema = z.object({ error: z.string(), message: z.string() });
export type ErrorResponse = z.infer<typeof errorResponseSchema>;

export const skillEntrySchema = z.object({
  name: z.string(),
  description: z.string(),
  userInvocable: z.boolean(),
  source: z.enum(['project', 'personal']),
  alsoInProject: z.boolean(),
});
export type SkillEntry = z.infer<typeof skillEntrySchema>;

export const skillsResponseSchema = z.object({ skills: z.array(skillEntrySchema) });
export type SkillsResponse = z.infer<typeof skillsResponseSchema>;
