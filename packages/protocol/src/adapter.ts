import { z } from 'zod';

export const ADAPTER_FILE = '.claude/projeto.json';
export const ADAPTER_SCHEMA_FILE = 'projeto.schema.json';
export const ADAPTER_SCHEMA_SKILL = 'setup-project';

export type SchemaValue = string | number | boolean;

export interface SchemaNode {
  type?: string | string[] | undefined;
  title?: string | undefined;
  description?: string | undefined;
  properties?: Record<string, SchemaNode> | undefined;
  required?: string[] | undefined;
  enum?: SchemaValue[] | undefined;
  items?: SchemaNode | undefined;
  examples?: unknown[] | undefined;
}

export const schemaNodeSchema: z.ZodType<SchemaNode> = z.lazy(() =>
  z.looseObject({
    type: z.union([z.string(), z.array(z.string())]).optional(),
    title: z.string().optional(),
    description: z.string().optional(),
    properties: z.record(z.string(), schemaNodeSchema).optional(),
    required: z.array(z.string()).optional(),
    enum: z.array(z.union([z.string(), z.number(), z.boolean()])).optional(),
    items: schemaNodeSchema.optional(),
    examples: z.array(z.unknown()).optional(),
  }),
);

export const adapterProblemSchema = z.object({
  code: z.enum(['schema_not_readable', 'file_not_readable']),
  detail: z.string(),
});
export type AdapterProblem = z.infer<typeof adapterProblemSchema>;

export const adapterValuesSchema = z.record(z.string(), z.unknown());
export type AdapterValues = z.infer<typeof adapterValuesSchema>;

export const adapterResponseSchema = z.object({
  file: z.string(),
  schema: schemaNodeSchema.nullable(),
  schemaPath: z.string().nullable(),
  current: adapterValuesSchema.nullable(),
  version: z.string().nullable(),
  problems: z.array(adapterProblemSchema),
});
export type AdapterResponse = z.infer<typeof adapterResponseSchema>;

export const adapterDraftBodySchema = z.object({ values: adapterValuesSchema });
export type AdapterDraftBody = z.infer<typeof adapterDraftBodySchema>;

export const adapterInvalidFieldSchema = z.object({
  path: z.string(),
  code: z.enum(['required', 'wrong_type', 'not_allowed']),
});
export type AdapterInvalidField = z.infer<typeof adapterInvalidFieldSchema>;

export const adapterPreviewSchema = z.object({
  text: z.string(),
  keptKeys: z.array(z.string()),
  invalid: z.array(adapterInvalidFieldSchema),
});
export type AdapterPreview = z.infer<typeof adapterPreviewSchema>;

export const writeAdapterBodySchema = z.object({
  values: adapterValuesSchema,
  version: z.string().nullable(),
});
export type WriteAdapterBody = z.infer<typeof writeAdapterBodySchema>;

export const adapterWrittenSchema = z.object({ text: z.string(), version: z.string() });
export type AdapterWritten = z.infer<typeof adapterWrittenSchema>;
