import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  DATA_FOLDER,
  LOOPBACK_HOST,
  SERVICE_FILE,
  serviceRecordSchema,
  TOKEN_FILE,
} from '@crowd-control/protocol';

export const WIDGET_SURFACE = '?surface=widget';
export const FACE_PATH = '/assistant';

export interface ServicePage {
  url: string;
  token: string;
}

export interface ServiceProbe {
  readText: (path: string) => string | null;
  isRunning: (pid: number) => boolean;
}

export function serviceDataFolder(environment: Record<string, string | undefined>): string {
  return environment.CROWD_CONTROL_HOME ?? join(homedir(), DATA_FOLDER);
}

export function findServiceFacePage(folder: string, probe: ServiceProbe): ServicePage | null {
  const recordText = probe.readText(join(folder, SERVICE_FILE));
  const token = probe.readText(join(folder, TOKEN_FILE))?.trim() ?? '';
  if (recordText === null || token === '') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(recordText);
  } catch {
    return null;
  }
  const record = serviceRecordSchema.safeParse(parsed);
  if (!record.success || !probe.isRunning(record.data.pid)) return null;
  return {
    url: `http://${LOOPBACK_HOST}:${String(record.data.port)}${FACE_PATH}${WIDGET_SURFACE}`,
    token,
  };
}
