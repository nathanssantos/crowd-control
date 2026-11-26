import { z } from 'zod';
import { permissionModeSchema } from './model.ts';

export const MAX_DENY_RULES = 100;
export const MAX_DENY_RULE_LENGTH = 300;
export const DENY_RULE_PATTERN = /^[a-z][\w-]*(?:\([^\n\r]+\))?$/i;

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
