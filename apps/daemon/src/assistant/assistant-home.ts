import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  ASSISTANT_HOME_FOLDER,
  assistantSettingsOf,
  type WorkspaceSettings,
} from '@crowd-control/protocol';

const OWNER_ONLY_DIRECTORY = 0o700;

export function assistantHomeOf(settings: WorkspaceSettings, browseRoot: string): string {
  return (
    assistantSettingsOf(settings).home ??
    join(settings.projectsFolder ?? browseRoot, ASSISTANT_HOME_FOLDER)
  );
}

export function ensureAssistantHome(home: string): string {
  mkdirSync(home, { recursive: true, mode: OWNER_ONLY_DIRECTORY });
  return home;
}
