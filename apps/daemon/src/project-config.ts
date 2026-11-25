import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  heavyCommandsSchema,
  type HeavyWorkResponse,
  MAX_WORK_ACTIONS,
  PROJECT_CONFIG_FILE,
  type ProjectConfig,
  type ProjectConfigProblem,
  projectConfigSchema,
  type WorkAction,
  workActionIconSchema,
  workActionSchema,
  type WorkActionsResponse,
} from '@crowd-control/protocol';
import { z } from 'zod';

const FALLBACK_ICON = 'ask';
const iconFieldSchema = z.object({ icon: z.string() });

export interface ProjectConfigReading {
  declared: boolean;
  config: ProjectConfig;
  problems: ProjectConfigProblem[];
}

export function readProjectConfig(projectPath: string): ProjectConfigReading {
  const file = join(projectPath, PROJECT_CONFIG_FILE);
  if (!existsSync(file)) return { declared: false, config: {}, problems: [] };
  try {
    const raw: unknown = JSON.parse(readFileSync(file, 'utf8'));
    return { declared: true, config: projectConfigSchema.parse(raw), problems: [] };
  } catch (error) {
    const detail =
      error instanceof z.ZodError
        ? z.prettifyError(error)
        : error instanceof Error
          ? error.message
          : 'unknown failure';
    return {
      declared: true,
      config: {},
      problems: [{ code: 'not_readable', position: null, detail }],
    };
  }
}

export function readWorkActions(projectPath: string): WorkActionsResponse {
  const { config, problems } = readProjectConfig(projectPath);
  const written = config.actions ?? [];
  const actions: WorkAction[] = [];
  const found: ProjectConfigProblem[] = [...problems];
  for (const [index, raw] of written.slice(0, MAX_WORK_ACTIONS).entries()) {
    const position = index + 1;
    const icon = iconFieldSchema.safeParse(raw);
    const knownIcon = !icon.success || workActionIconSchema.safeParse(icon.data.icon).success;
    const parsed = workActionSchema.safeParse(
      knownIcon ? raw : { ...(raw as object), icon: FALLBACK_ICON },
    );
    if (!parsed.success) {
      found.push({ code: 'invalid_action', position, detail: z.prettifyError(parsed.error) });
      continue;
    }
    if (!knownIcon) found.push({ code: 'unknown_icon', position, detail: icon.data.icon });
    actions.push(parsed.data);
  }
  if (written.length > MAX_WORK_ACTIONS) {
    found.push({ code: 'too_many_actions', position: null, detail: String(written.length) });
  }
  return { declared: config.actions !== undefined, actions, problems: found };
}

export function readHeavyWork(projectPath: string): HeavyWorkResponse {
  const { config, problems } = readProjectConfig(projectPath);
  const [unreadable] = problems;
  if (unreadable) return { commands: [], problem: unreadable.detail };
  if (config.heavyWork === undefined) return { commands: [], problem: null };
  const declared = heavyCommandsSchema.safeParse(config.heavyWork);
  return declared.success
    ? { commands: declared.data, problem: null }
    : { commands: [], problem: z.prettifyError(declared.error) };
}
