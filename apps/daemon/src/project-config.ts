import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  denyRuleSchema,
  MAX_DENY_RULES,
  heavyCommandsSchema,
  type HeavyWorkResponse,
  MAX_WORK_ACTIONS,
  NO_PERMISSION_POLICY,
  permissionModeSchema,
  type PermissionPolicy,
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

function asWritten(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

const permissionsBlockSchema = z.looseObject({
  initialMode: z.unknown().optional(),
  deny: z.unknown().optional(),
});

export function readPermissionPolicy(projectPath: string): PermissionPolicy {
  const { config, problems } = readProjectConfig(projectPath);
  if (config.permissions === undefined) {
    return {
      ...NO_PERMISSION_POLICY,
      problems: problems.map(({ position, detail }) => ({
        code: 'not_readable',
        position,
        detail,
      })),
    };
  }
  const block = permissionsBlockSchema.safeParse(config.permissions);
  if (!block.success) {
    return {
      ...NO_PERMISSION_POLICY,
      declared: true,
      problems: [
        { code: 'invalid_permissions', position: null, detail: z.prettifyError(block.error) },
      ],
    };
  }
  const found: PermissionPolicy['problems'] = [];
  const mode = permissionModeSchema.safeParse(block.data.initialMode);
  if (block.data.initialMode !== undefined && !mode.success) {
    found.push({ code: 'invalid_mode', position: null, detail: asWritten(block.data.initialMode) });
  }
  const rules = Array.isArray(block.data.deny) ? block.data.deny : [];
  if (block.data.deny !== undefined && !Array.isArray(block.data.deny)) {
    found.push({ code: 'invalid_rule', position: null, detail: 'deny' });
  }
  const deny: string[] = [];
  for (const [index, raw] of rules.slice(0, MAX_DENY_RULES).entries()) {
    const rule = denyRuleSchema.safeParse(raw);
    if (rule.success) deny.push(rule.data);
    else found.push({ code: 'invalid_rule', position: index + 1, detail: asWritten(raw) });
  }
  if (rules.length > MAX_DENY_RULES) {
    found.push({ code: 'too_many_rules', position: null, detail: String(rules.length) });
  }
  return {
    declared: true,
    initialMode: mode.success ? mode.data : null,
    deny: [...new Set(deny)],
    problems: found,
  };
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
