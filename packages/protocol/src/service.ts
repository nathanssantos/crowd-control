import { z } from 'zod';

export const SERVICE_FILE = 'service.json';
export const TOKEN_FILE = 'token';
export const HOOK_SECRET_FILE = 'hook-secret';
export const DATA_FOLDER = '.crowd-control';
export const MACHINE_SETTINGS_FILE = 'env';
export const DEFAULT_PORT = 4317;
export const LOOPBACK_HOST = '127.0.0.1';

export const serviceRecordSchema = z.object({
  pid: z.number().int().positive(),
  port: z.number().int().min(1).max(65_535),
  startedAt: z.string(),
});
export type ServiceRecord = z.infer<typeof serviceRecordSchema>;
