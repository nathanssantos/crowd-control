import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectionSourceSchema } from '@crowd-control/protocol';
import { z } from 'zod';
import { SetupCheckFailed } from './setup-check.ts';
import { type RunPython, skillDirectoryWith } from './skill-files.ts';

const SETUP_SKILL = 'setup-project';
const DOCTOR_SCRIPT = 'doctor.py';
const CONFLICTS_SCRIPT = 'conflicts.py';
const TEAM_ADAPTER = join('.claude', 'projeto.json');
const BRIDGE_TIMEOUT_MS = 1000 * 30; // 30 s
const ISOLATED = ['-I', '-B'];
const WITHOUT_BYTECODE = ['-B'];

const SETUP_BRIDGE_SCRIPT = fileURLToPath(new URL('../bridge/setup_project.py', import.meta.url));

const describedSourceSchema = z.object({
  source: connectionSourceSchema,
  provider: z.string().nullable(),
  key: z.string().nullable(),
  hasCredential: z.boolean(),
});
export type DescribedSource = z.infer<typeof describedSourceSchema>;

const describedSchema = z.discriminatedUnion('configured', [
  z.object({ configured: z.literal(false) }),
  z.object({
    configured: z.literal(true),
    root: z.string(),
    keys: z.object({
      file: z.string(),
      list: z.array(
        z.object({
          name: z.string(),
          description: z.string(),
          present: z.boolean(),
          hasDefault: z.boolean(),
        }),
      ),
    }),
    identity: z.object({
      provider: z.string().nullable(),
      login: z.string().nullable(),
      emails: z.array(z.string()),
      file: z.string(),
    }),
    sources: z.array(describedSourceSchema),
  }),
]);
export type DescribedSetup = Extract<z.infer<typeof describedSchema>, { configured: true }>;

const defaultSchema = z.object({ value: z.string().min(1).nullish() });

const conflictsSchema = z.array(
  z.object({
    file: z.string(),
    line: z.number().int().positive(),
    kind: z.string(),
    text: z.string(),
    team_rule: z.string(),
  }),
);
export type NoteConflict = z.infer<typeof conflictsSchema>[number];

export interface SetupBridge {
  describe: (projectPath: string) => Promise<DescribedSetup | null>;
  defaultOf: (projectPath: string, key: string) => Promise<string | null>;
  noteConflicts: (projectPath: string) => Promise<NoteConflict[]>;
}

export interface SetupBridgeOptions {
  run: RunPython;
  personalSkillsDirectory: string;
}

function skillOf(options: SetupBridgeOptions, projectPath: string): string | null {
  if (!existsSync(join(projectPath, TEAM_ADAPTER))) return null;
  return skillDirectoryWith(options, { projectPath, skill: SETUP_SKILL, file: DOCTOR_SCRIPT });
}

interface BridgeQuestion<T> {
  projectPath: string;
  argumentsList: string[];
  schema: z.ZodType<T>;
}

async function answer<T>(
  options: SetupBridgeOptions,
  { projectPath, argumentsList, schema }: BridgeQuestion<T>,
): Promise<T> {
  let output: string;
  try {
    output = await options.run(argumentsList, {
      cwd: projectPath,
      timeoutMs: BRIDGE_TIMEOUT_MS,
    });
  } catch {
    throw new SetupCheckFailed('The setup skill did not answer.');
  }
  const parsed = schema.safeParse(jsonOrNull(output));
  if (!parsed.success) throw new SetupCheckFailed('The setup skill answered in another format.');
  return parsed.data;
}

export function createSetupBridge(options: SetupBridgeOptions): SetupBridge {
  return {
    async describe(projectPath) {
      const skill = skillOf(options, projectPath);
      if (!skill) return null;
      const described = await answer(options, {
        projectPath,
        argumentsList: [...ISOLATED, SETUP_BRIDGE_SCRIPT, skill, 'describe'],
        schema: describedSchema,
      });
      return described.configured ? described : null;
    },

    async defaultOf(projectPath, key) {
      const skill = skillOf(options, projectPath);
      if (!skill) return null;
      const found = await answer(options, {
        projectPath,
        argumentsList: [...ISOLATED, SETUP_BRIDGE_SCRIPT, skill, 'default', key],
        schema: defaultSchema,
      });
      return found.value ?? null;
    },

    async noteConflicts(projectPath) {
      const skill = skillOf(options, projectPath);
      const script = skill ? join(skill, CONFLICTS_SCRIPT) : null;
      if (!script || !existsSync(script)) return [];
      return answer(options, {
        projectPath,
        argumentsList: [...WITHOUT_BYTECODE, script, '--json'],
        schema: conflictsSchema,
      });
    },
  };
}

function jsonOrNull(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
