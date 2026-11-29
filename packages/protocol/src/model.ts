import { z } from 'zod';
import { accountSwitchingSchema } from './accounts.ts';
import { assistantSettingsSchema } from './assistant.ts';

export const PROTOCOL_VERSION = 2;

export const FEATURES = ['needsYou', 'sessions', 'loops', 'assistant'] as const;
export type Feature = (typeof FEATURES)[number];

export const featureSwitchesSchema = z
  .object({
    needsYou: z.boolean(),
    sessions: z.boolean(),
    loops: z.boolean(),
    assistant: z.boolean(),
  })
  .partial();
export type FeatureSwitches = z.infer<typeof featureSwitchesSchema>;

export const ASSISTANT_OFF = 'assistant_off';

export function featureIsOn(settings: { features?: FeatureSwitches }, feature: Feature): boolean {
  return settings.features?.[feature] ?? true;
}

export const workspaceSettingsSchema = z.object({
  alertsEnabled: z.boolean(),
  accountSwitching: accountSwitchingSchema.optional(),
  sourceWatchMinutes: z.number().int().min(0).max(1440).optional(),
  skillsPython: z.string().optional(),
  projectsFolder: z.string().optional(),
  assistant: assistantSettingsSchema.optional(),
  features: featureSwitchesSchema.optional(),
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
