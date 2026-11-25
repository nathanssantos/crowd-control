import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  type DeliveriesResponse,
  type DeliveriesSnapshot,
  deliveriesSnapshotSchema,
  type Delivery,
} from '@crowd-control/protocol';
import { z } from 'zod';
import type { DaemonConfig } from './config.ts';
import { createSavedSnapshots } from './saved-snapshots.ts';
import { pythonRunner, type RunPython, type SkillFolders } from './skill-files.ts';
import { queueSkillOf, WorkCollectionFailed } from './work.ts';

const DELIVERIES_SCRIPT = 'deliveries.py';
const MEASURE_TIMEOUT_MS = 1000 * 60 * 5; // 5 min
const UNKNOWN_STAGE = '?';

const reviewNumberSchema = z.union([z.number(), z.string()]).transform(String);

const measuredSchema = z.object({
  review: reviewNumberSchema,
  title: z.string().nullish(),
  url: z.string().nullish(),
  branch: z.string().nullish(),
  target: z.string().nullish(),
  stage: z.string().nullish(),
  turn_of: z.string().nullish(),
  missing: z.string().nullish(),
  actions: z.array(z.string()).nullish(),
  pipeline: z.string().nullish(),
  behind_base: z.number().nullish(),
  tag: z.string().nullish(),
  card: z.string().nullish(),
  card_is: z.string().nullish(),
  card_should_be: z.string().nullish(),
  hours_logged: z.number().nullish(),
  error: z.string().nullish(),
});

const measurementSchema = z.object({
  deliveries: z.array(measuredSchema),
  warnings: z.array(z.string()).default([]),
});

export class DeliveriesFailed extends WorkCollectionFailed {}

export interface DeliveryReaderOptions extends SkillFolders {
  python: string;
  snapshotsDirectory: string;
  now: () => Date;
  run?: RunPython;
}

export interface DeliveryReader {
  latest: (projectPath: string) => DeliveriesResponse;
  measure: (projectPath: string) => Promise<DeliveriesResponse>;
}

export function deliveryReaderOptions(
  config: Pick<DaemonConfig, 'python' | 'personalSkillsDirectory' | 'dataDirectory'>,
  now: () => Date,
): DeliveryReaderOptions {
  return {
    python: config.python,
    personalSkillsDirectory: config.personalSkillsDirectory,
    snapshotsDirectory: join(config.dataDirectory, 'deliveries'),
    now,
  };
}

export function createDeliveryReader(options: DeliveryReaderOptions): DeliveryReader {
  const run = options.run ?? pythonRunner(options.python);
  const saved = createSavedSnapshots(options.snapshotsDirectory, deliveriesSnapshotSchema);
  const running = new Map<string, Promise<DeliveriesResponse>>();

  function scriptOf(projectPath: string): string | null {
    const skill = queueSkillOf(options, projectPath);
    if (!skill) return null;
    const script = join(skill, DELIVERIES_SCRIPT);
    return existsSync(script) ? script : null;
  }

  async function measureNow(projectPath: string, script: string): Promise<DeliveriesResponse> {
    let snapshot: DeliveriesSnapshot;
    try {
      const output = await run([script, 'measure'], {
        cwd: projectPath,
        timeoutMs: MEASURE_TIMEOUT_MS,
      });
      const measured = measurementSchema.parse(JSON.parse(output));
      snapshot = {
        measuredAt: options.now().toISOString(),
        deliveries: measured.deliveries.map(deliveryOf),
        warnings: measured.warnings,
      };
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown failure';
      throw new DeliveriesFailed(`The queue skill did not answer as expected: ${reason}`, {
        cause: error,
      });
    }
    saved.keep(projectPath, snapshot);
    return { available: true, snapshot };
  }

  return {
    latest: (projectPath) => ({
      available: scriptOf(projectPath) !== null,
      snapshot: saved.latest(projectPath),
    }),

    measure(projectPath) {
      const script = scriptOf(projectPath);
      if (!script) return Promise.resolve({ available: false, snapshot: null });
      const inFlight = running.get(projectPath);
      if (inFlight) return inFlight;
      const started = measureNow(projectPath, script).finally(() => {
        running.delete(projectPath);
      });
      running.set(projectPath, started);
      return started;
    },
  };
}

function deliveryOf(measured: z.infer<typeof measuredSchema>): Delivery {
  return {
    review: measured.review,
    title: measured.title ?? null,
    url: measured.url ?? null,
    branch: measured.branch ?? null,
    target: measured.target ?? null,
    stage: measured.stage ?? UNKNOWN_STAGE,
    turnOf: measured.turn_of ?? null,
    missing: measured.missing ?? null,
    actions: measured.actions ?? [],
    pipeline: measured.pipeline ?? null,
    behindBase: measured.behind_base ?? null,
    tag: measured.tag ?? null,
    card: measured.card ?? null,
    cardStatus: measured.card_is ?? null,
    cardShouldBe: measured.card_should_be ?? null,
    hoursLogged: measured.hours_logged ?? 0,
    problem: measured.error ?? null,
  };
}
