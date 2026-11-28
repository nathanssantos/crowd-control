import { z } from 'zod';
import { accountSwitchingSchema } from './accounts.ts';
import { assistantSettingsSchema } from './assistant.ts';

export const PROTOCOL_VERSION = 2;

export const workspaceSettingsSchema = z.object({
  alertsEnabled: z.boolean(),
  accountSwitching: accountSwitchingSchema.optional(),
  sourceWatchMinutes: z.number().int().min(0).max(1440).optional(),
  skillsPython: z.string().optional(),
  projectsFolder: z.string().optional(),
  assistant: assistantSettingsSchema.optional(),
});
export type WorkspaceSettings = z.infer<typeof workspaceSettingsSchema>;

export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings = {
  alertsEnabled: true,
};

export const projectSchema = z.object({
  id: z.string(),
  name: z.string(),
  path: z.string(),
  createdAt: z.string(),
});
export type Project = z.infer<typeof projectSchema>;
