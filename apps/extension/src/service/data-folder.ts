import { readFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import {
  DATA_FOLDER,
  SERVICE_FILE,
  type ServiceRecord,
  serviceRecordSchema,
  TOKEN_FILE,
} from '@crowd-control/protocol';

export const HOME_VARIABLE = 'CROWD_CONTROL_HOME';
const HOME_SHORTCUT = '~';

export interface DataFolderSources {
  environment: Readonly<Record<string, string | undefined>>;
  setting: string;
  homeDirectory: string;
}

export function dataFolderOf(sources: DataFolderSources): string {
  const fromEnvironment = sources.environment[HOME_VARIABLE]?.trim() ?? '';
  if (fromEnvironment !== '') return resolve(fromEnvironment);
  const fromSetting = sources.setting.trim();
  if (fromSetting === '') return join(sources.homeDirectory, DATA_FOLDER);
  if (fromSetting === HOME_SHORTCUT || fromSetting.startsWith(`${HOME_SHORTCUT}/`)) {
    return join(sources.homeDirectory, fromSetting.slice(HOME_SHORTCUT.length));
  }
  return isAbsolute(fromSetting) ? fromSetting : join(sources.homeDirectory, fromSetting);
}

export function readServiceRecord(folder: string): ServiceRecord | null {
  const text = readTextOrNull(join(folder, SERVICE_FILE));
  if (text === null) return null;
  try {
    const parsed = serviceRecordSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function readToken(folder: string): string | null {
  const text = readTextOrNull(join(folder, TOKEN_FILE))?.trim() ?? '';
  return text === '' ? null : text;
}

function readTextOrNull(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}
