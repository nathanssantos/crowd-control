import { z } from 'zod';

export const DEFAULT_ACCOUNT_ID = 'default';
export const DEFAULT_SESSION_THRESHOLD = 0.9;

export const accountIdentitySchema = z.object({
  organization: z.string().nullable(),
  plan: z.string().nullable(),
  email: z.string().nullable(),
  authentication: z.string().nullable(),
  checkedAt: z.string(),
});
export type AccountIdentity = z.infer<typeof accountIdentitySchema>;

export const accountSchema = z.object({
  id: z.string(),
  label: z.string(),
  configDirectory: z.string().nullable(),
  enabled: z.boolean(),
  allowedProjectIds: z.array(z.string()).nullable(),
  identity: accountIdentitySchema.nullable(),
});
export type Account = z.infer<typeof accountSchema>;

export const DEFAULT_ACCOUNT: Account = {
  id: DEFAULT_ACCOUNT_ID,
  label: '',
  configDirectory: null,
  enabled: true,
  allowedProjectIds: null,
  identity: null,
};

export const accountSwitchReasonSchema = z.enum([
  'started',
  'near_limit',
  'limit_reached',
  'preferred_back',
  'not_available',
]);
export type AccountSwitchReason = z.infer<typeof accountSwitchReasonSchema>;

export const accountSwitchingSchema = z.object({
  automatic: z.boolean(),
  sessionThreshold: z.number().min(0.5).max(1),
});
export type AccountSwitching = z.infer<typeof accountSwitchingSchema>;

export const DEFAULT_ACCOUNT_SWITCHING: AccountSwitching = {
  automatic: true,
  sessionThreshold: DEFAULT_SESSION_THRESHOLD,
};

export const addAccountBodySchema = z.object({ label: z.string().trim().min(1).max(60) });
export type AddAccountBody = z.infer<typeof addAccountBodySchema>;

export const updateAccountBodySchema = z.object({
  label: z.string().trim().min(1).max(60).optional(),
  enabled: z.boolean().optional(),
  allowedProjectIds: z.array(z.string()).nullable().optional(),
});
export type UpdateAccountBody = z.infer<typeof updateAccountBodySchema>;

export const orderAccountsBodySchema = z.object({ accountIds: z.array(z.string()).min(1) });
export type OrderAccountsBody = z.infer<typeof orderAccountsBodySchema>;

export const accountResponseSchema = z.object({
  account: accountSchema,
  loginCommand: z.string().nullable(),
});
export type AccountResponse = z.infer<typeof accountResponseSchema>;
