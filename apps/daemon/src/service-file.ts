import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SERVICE_FILE, type ServiceRecord, serviceRecordSchema } from '@crowd-control/protocol';

const OWNER_ONLY = 0o600;

export function announceService(dataDirectory: string, record: ServiceRecord): void {
  writeFileSync(join(dataDirectory, SERVICE_FILE), `${JSON.stringify(record)}\n`, {
    mode: OWNER_ONLY,
  });
}

export function withdrawService(dataDirectory: string, pid: number): void {
  const file = join(dataDirectory, SERVICE_FILE);
  try {
    const record = serviceRecordSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
    if (record.pid === pid) rmSync(file);
  } catch {
    return;
  }
}
