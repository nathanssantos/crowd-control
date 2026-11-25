import { z } from 'zod';

export const MAX_SECRET_LENGTH = 8192;
export const SETUP_KEY_NAME = /^[A-Z_]\w*$/i;

export const setupFileRefusalSchema = z.enum([
  'not_ignored',
  'outside_project',
  'not_a_repository',
]);
export type SetupFileRefusal = z.infer<typeof setupFileRefusalSchema>;

export const setupFileSchema = z.object({
  path: z.string(),
  refusal: setupFileRefusalSchema.nullable(),
});
export type SetupFile = z.infer<typeof setupFileSchema>;

export const setupKeySchema = z.object({
  name: z.string(),
  description: z.string(),
  present: z.boolean(),
  hasDefault: z.boolean(),
});
export type SetupKey = z.infer<typeof setupKeySchema>;

export const setupIdentitySchema = z.object({
  provider: z.string().nullable(),
  login: z.string().nullable(),
  emails: z.array(z.string()),
  suggestedEmails: z.array(z.string()),
  file: setupFileSchema,
});
export type SetupIdentity = z.infer<typeof setupIdentitySchema>;

export const setupNoteSchema = z.object({
  file: z.string(),
  line: z.number().int().positive(),
  kind: z.string(),
  text: z.string(),
  teamRule: z.string(),
  editable: z.boolean(),
});
export type SetupNote = z.infer<typeof setupNoteSchema>;

export const setupDetailsSchema = z.object({
  keys: z.object({ file: setupFileSchema, list: z.array(setupKeySchema) }),
  identity: setupIdentitySchema,
  notes: z.array(setupNoteSchema),
});
export type SetupDetails = z.infer<typeof setupDetailsSchema>;

export const setupDetailsResponseSchema = z.object({
  available: z.boolean(),
  details: setupDetailsSchema.nullable(),
});
export type SetupDetailsResponse = z.infer<typeof setupDetailsResponseSchema>;

export const saveSetupKeyBodySchema = z.union([
  z.object({ value: z.string().min(1).max(MAX_SECRET_LENGTH) }).strict(),
  z.object({ useDefault: z.literal(true) }).strict(),
]);
export type SaveSetupKeyBody = z.infer<typeof saveSetupKeyBodySchema>;

export const saveSetupIdentityBodySchema = z.object({
  login: z.string().trim().max(200).nullable(),
  emails: z.array(z.email()).max(20),
});
export type SaveSetupIdentityBody = z.infer<typeof saveSetupIdentityBodySchema>;

export const setupNoteDecisionSchema = z.enum(['remove', 'move']);
export type SetupNoteDecision = z.infer<typeof setupNoteDecisionSchema>;

export const decideSetupNoteBodySchema = z.object({
  line: z.number().int().positive(),
  text: z.string().min(1),
  decision: setupNoteDecisionSchema,
});
export type DecideSetupNoteBody = z.infer<typeof decideSetupNoteBodySchema>;

export const connectionSourceSchema = z.enum(['code', 'tasks', 'time_tracking', 'design']);
export type ConnectionSource = z.infer<typeof connectionSourceSchema>;

export const connectionStateSchema = z.enum(['ok', 'error', 'not_configured']);
export type ConnectionState = z.infer<typeof connectionStateSchema>;

export const connectionFixSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('missing_key'), key: z.string() }),
  z.object({ kind: z.literal('refused_key'), key: z.string() }),
  z.object({ kind: z.literal('certificate') }),
]);
export type ConnectionFix = z.infer<typeof connectionFixSchema>;

export const connectionSchema = z.object({
  source: connectionSourceSchema,
  provider: z.string().nullable(),
  state: connectionStateSchema,
  message: z.string().nullable(),
  fix: connectionFixSchema.nullable(),
});
export type Connection = z.infer<typeof connectionSchema>;

export const connectionsResponseSchema = z.object({
  available: z.boolean(),
  checkedAt: z.string().nullable(),
  connections: z.array(connectionSchema),
});
export type ConnectionsResponse = z.infer<typeof connectionsResponseSchema>;

export const pythonCandidateSchema = z.object({
  path: z.string(),
  version: z.string(),
  supported: z.boolean(),
});
export type PythonCandidate = z.infer<typeof pythonCandidateSchema>;

export const machineCheckSchema = z.object({
  checkedAt: z.string(),
  claudeCode: z.object({ path: z.string().nullable(), version: z.string().nullable() }),
  python: z.object({
    inUse: z.string(),
    found: pythonCandidateSchema.nullable(),
    candidates: z.array(pythonCandidateSchema),
  }),
  projectsFolder: z.object({ path: z.string(), chosen: z.boolean() }),
  adaptedProjects: z.array(z.object({ name: z.string(), path: z.string() })),
});
export type MachineCheck = z.infer<typeof machineCheckSchema>;

export const choosePythonBodySchema = z.object({ path: z.string().min(1) });
export type ChoosePythonBody = z.infer<typeof choosePythonBodySchema>;

export const chooseProjectsFolderBodySchema = z.object({ path: z.string().min(1) });
export type ChooseProjectsFolderBody = z.infer<typeof chooseProjectsFolderBodySchema>;
