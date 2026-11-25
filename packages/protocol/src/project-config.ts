import { z } from 'zod';
import { permissionModeSchema } from './model.ts';

export const PROJECT_CONFIG_FILE = '.claude/crowd-control.json';
export const MAX_WORK_ACTIONS = 12;
export const MAX_DENY_RULES = 100;
export const MAX_DENY_RULE_LENGTH = 300;
export const DENY_RULE_PATTERN = /^[a-z][\w-]*(?:\([^\n\r]+\))?$/i;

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

export const projectConfigSchema = z.looseObject({
  actions: z.array(z.unknown()).optional(),
  permissions: z.unknown().optional(),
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

export const denyRuleSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_DENY_RULE_LENGTH)
  .regex(DENY_RULE_PATTERN);

export const policyProblemSchema = z.object({
  code: z.enum([
    'not_readable',
    'invalid_permissions',
    'invalid_mode',
    'invalid_rule',
    'too_many_rules',
  ]),
  position: z.number().nullable(),
  detail: z.string(),
});
export type PolicyProblem = z.infer<typeof policyProblemSchema>;

export const permissionPolicySchema = z.object({
  declared: z.boolean(),
  initialMode: permissionModeSchema.nullable(),
  deny: z.array(denyRuleSchema),
  problems: z.array(policyProblemSchema),
});
export type PermissionPolicy = z.infer<typeof permissionPolicySchema>;

export const NO_PERMISSION_POLICY: PermissionPolicy = {
  declared: false,
  initialMode: null,
  deny: [],
  problems: [],
};
