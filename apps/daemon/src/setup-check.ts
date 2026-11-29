import { join } from 'node:path';
import { setupCommandIn } from '@crowd-control/core';
import type { SetupReport, SetupResponse } from '@crowd-control/protocol';
import { z } from 'zod';
import type { DaemonConfig } from './config.ts';
import { pythonRunner, type RunPython, skillDirectoryWith } from './skill-files.ts';

const SETUP_SKILL = 'setup-project';
const DOCTOR_SCRIPT = 'doctor.py';
const DOCTOR_TIMEOUT_MS = 1000 * 60 * 2; // 2 min
const EXIT_CODE_WHEN_SOMETHING_IS_MISSING = 1;

export class SetupCheckFailed extends Error {}

const doctorSchema = z.object({
  missing_required: z.array(z.string()).default([]),
  missing_optional: z.array(z.string()).default([]),
  env_missing: z.array(z.string()).default([]),
  env_present: z.array(z.string()).default([]),
  fix: z.record(z.string(), z.string()).default({}),
  env_file: z.string().nullish(),
  gh_login: z.string().nullish(),
});

export interface SetupCheckOptions {
  python: string;
  personalSkillsDirectory: string;
  now: () => Date;
  run?: RunPython;
}

export interface SetupCheck {
  check: (projectPath: string) => Promise<SetupResponse>;
  commandFor: (projectPath: string, item: string) => Promise<string | null>;
}

export function setupCheckOptions(
  config: Pick<DaemonConfig, 'python' | 'personalSkillsDirectory'>,
  now: () => Date,
): SetupCheckOptions {
  return { python: config.python, personalSkillsDirectory: config.personalSkillsDirectory, now };
}

export function createSetupCheck(options: SetupCheckOptions): SetupCheck {
  const run = options.run ?? pythonRunner(options.python);
  const lastReports = new Map<string, SetupReport>();

  async function check(projectPath: string): Promise<SetupResponse> {
    const skill = skillDirectoryWith(options, {
      projectPath,
      skill: SETUP_SKILL,
      file: DOCTOR_SCRIPT,
    });
    if (!skill) return { available: false, report: null };
    try {
      const output = await run([join(skill, DOCTOR_SCRIPT), '--json'], {
        cwd: projectPath,
        timeoutMs: DOCTOR_TIMEOUT_MS,
        answersWithExitCode: EXIT_CODE_WHEN_SOMETHING_IS_MISSING,
      });
      const doctor = doctorSchema.parse(JSON.parse(output));
      const report: SetupReport = {
        checkedAt: options.now().toISOString(),
        missingRequired: doctor.missing_required,
        missingOptional: doctor.missing_optional,
        missingKeys: doctor.env_missing,
        presentKeys: doctor.env_present,
        fixes: doctor.fix,
        commands: commandsIn(doctor.fix),
        codeHostLogin: doctor.gh_login ?? null,
        keysFile: doctor.env_file ?? null,
      };
      lastReports.set(projectPath, report);
      return { available: true, report };
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown failure';
      throw new SetupCheckFailed(`The setup skill did not answer as expected: ${reason}`, {
        cause: error,
      });
    }
  }

  return {
    check,
    async commandFor(projectPath, item) {
      const report = lastReports.get(projectPath) ?? (await check(projectPath)).report;
      const commands = new Map(Object.entries(report?.commands ?? {}));
      return commands.get(item) ?? null;
    },
  };
}

function commandsIn(fixes: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(fixes).flatMap(([item, fix]) => {
      const command = setupCommandIn(fix);
      return command === null ? [] : [[item, command]];
    }),
  );
}
