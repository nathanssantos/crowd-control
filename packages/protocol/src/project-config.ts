import { z } from 'zod';

export const PROJECT_CONFIG_FILE = '.claude/crowd-control.json';
export const MAX_WORK_ACTIONS = 12;

export const workActionIcons = [
  'ask',
  'build',
  'review',
  'deliver',
  'loop',
  'survey',
  'write',
  'time',
  'document',
  'branch',
  'skill',
] as const;
export const workActionIconSchema = z.enum(workActionIcons);
export type WorkActionIcon = z.infer<typeof workActionIconSchema>;

export const workActionDestinationSchema = z.enum(['project_agent', 'new_session']);
export type WorkActionDestination = z.infer<typeof workActionDestinationSchema>;

export const workActionSchema = z.object({
  label: z.string().trim().min(1).max(40),
  icon: workActionIconSchema.default('ask'),
  request: z.string().trim().min(1).max(4000),
  to: workActionDestinationSchema.default('project_agent'),
});
export type WorkAction = z.infer<typeof workActionSchema>;

const MAX_HEAVY_COMMANDS = 40;
const MAX_HEAVY_TEXT = 200;
const MAX_RESOURCES = 20;
const heavyText = z.string().trim().min(1).max(MAX_HEAVY_TEXT);

export const heavyCommandSchema = z.object({
  label: heavyText,
  command: heavyText,
  resources: z.array(heavyText).max(MAX_RESOURCES).default([]),
});
export type HeavyCommand = z.infer<typeof heavyCommandSchema>;

export const heavyCommandsSchema = z.array(heavyCommandSchema).max(MAX_HEAVY_COMMANDS);

export const projectConfigSchema = z.looseObject({
  actions: z.array(z.unknown()).optional(),
  permissions: z.unknown().optional(),
  heavyWork: z.unknown().optional(),
});
export type ProjectConfig = z.infer<typeof projectConfigSchema>;

export const projectConfigProblemSchema = z.object({
  code: z.enum(['not_readable', 'invalid_action', 'unknown_icon', 'too_many_actions']),
  position: z.number().nullable(),
  detail: z.string(),
});
export type ProjectConfigProblem = z.infer<typeof projectConfigProblemSchema>;

export const workActionsResponseSchema = z.object({
  declared: z.boolean(),
  actions: z.array(workActionSchema),
  problems: z.array(projectConfigProblemSchema),
});
export type WorkActionsResponse = z.infer<typeof workActionsResponseSchema>;
