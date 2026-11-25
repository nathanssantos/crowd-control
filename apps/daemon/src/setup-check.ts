import { join } from 'node:path';
import type { SetupResponse } from '@crowd-control/protocol';
import { z } from 'zod';
import type { DaemonConfig } from './config.ts';
import { pythonRunner, type RunPython, skillDirectoryWith } from './skill-files.ts';

const SETUP_SKILL = 'setup-project';
const DOCTOR_SCRIPT = 'doctor.py';
const DOCTOR_TIMEOUT_MS = 1000 * 60 * 2; // 2 min

export class SetupCheckFailed extends Error {}

const doctorSchema = z.object({
  missing_required: z.array(z.string()).default([]),
  missing_optional: z.array(z.string()).default([]),
  env_missing: z.array(z.string()).default([]),
  env_present: z.array(z.string()).default([]),
  fix: z.record(z.string(), z.string()).default({}),
  env_file: z.string().nullish(),
});

export interface SetupCheckOptions {
  python: string;
  personalSkillsDirectory: string;
  now: () => Date;
  run?: RunPython;
}

export interface SetupCheck {
  check: (projectPath: string) => Promise<SetupResponse>;
}

export function setupCheckOptions(
  config: Pick<DaemonConfig, 'python' | 'personalSkillsDirectory'>,
  now: () => Date,
): SetupCheckOptions {
  return { python: config.python, personalSkillsDirectory: config.personalSkillsDirectory, now };
}

export function createSetupCheck(options: SetupCheckOptions): SetupCheck {
  const run = options.run ?? pythonRunner(options.python);
  return {
    async check(projectPath) {
      const skill = skillDirectoryWith(options, projectPath, SETUP_SKILL, DOCTOR_SCRIPT);
      if (!skill) return { available: false, report: null };
      try {
        const output = await run([join(skill, DOCTOR_SCRIPT), '--json'], {
          cwd: projectPath,
          timeoutMs: DOCTOR_TIMEOUT_MS,
        });
        const doctor = doctorSchema.parse(JSON.parse(output));
        return {
          available: true,
          report: {
            checkedAt: options.now().toISOString(),
            missingRequired: doctor.missing_required,
            missingOptional: doctor.missing_optional,
            missingKeys: doctor.env_missing,
            presentKeys: doctor.env_present,
            fixes: doctor.fix,
            keysFile: doctor.env_file ?? null,
          },
        };
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'unknown failure';
        throw new SetupCheckFailed(`The setup skill did not answer as expected: ${reason}`, {
          cause: error,
        });
      }
    },
  };
}
