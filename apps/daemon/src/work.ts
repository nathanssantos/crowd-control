import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  type FoundPending,
  type PendingKind,
  type Review,
  type ReviewRole,
  type WorkItem,
  type WorkResponse,
  type WorkSnapshot,
  workSnapshotSchema,
  type WorkSourceState,
} from '@crowd-control/protocol';
import { z } from 'zod';
import type { DaemonConfig } from './config.ts';
import { createSavedSnapshots } from './saved-snapshots.ts';
import {
  pythonRunner,
  type RunPython,
  type SkillFolders,
  skillDirectoryWith,
} from './skill-files.ts';

const QUEUE_SKILL = 'queue';
const COLLECT_SCRIPT = 'collect.py';
const COLLECTED_SOURCES = ['tasks', 'code'];
const COLLECT_TIMEOUT_MS = 1000 * 60 * 5; // 5 min
const TEAM_ADAPTER = join('.claude', 'projeto.json');

export class WorkCollectionFailed extends Error {}

const failedSourceSchema = z.object({ error: z.string() });
const unconfiguredSourceSchema = z.object({ not_configured: z.literal(true) });

const collectedItemSchema = z.object({
  key: z.string(),
  title: z.string().default(''),
  status: z.string().default(''),
  url: z.string().nullish(),
  parent: z.string().nullish(),
  has_description: z.boolean().nullish(),
  updated_on: z.string().nullish(),
  pending_subtasks: z.array(z.unknown()).nullish(),
});
type CollectedItem = z.infer<typeof collectedItemSchema>;

const cardToMoveSchema = z.object({
  key: z.string(),
  title: z.string().default(''),
  why: z.string().nullish(),
});

const collectedTasksSchema = z.object({
  list: z.string().nullish(),
  todo: z.array(collectedItemSchema).default([]),
  in_flight: z.array(collectedItemSchema).default([]),
  rejected: z.array(collectedItemSchema).default([]),
  cards_to_move: z.unknown().optional(),
  board_coherence: z.object({ actual_board_columns: z.array(z.string()).default([]) }).nullish(),
});

const collectedReviewSchema = z.object({
  number: z.number(),
  title: z.string().default(''),
  branch: z.string().nullish(),
  url: z.string().nullish(),
  draft: z.boolean().nullish(),
  pipeline: z.string().nullish(),
  conflicts: z.boolean().nullish(),
  merge_state: z.string().nullish(),
  approved_by: z.array(z.string()).default([]),
  open_threads: z.array(z.unknown()).default([]),
  delivery_tasks: z.array(z.string()).nullish(),
  cited_tasks: z.array(z.string()).nullish(),
});
type CollectedReview = z.infer<typeof collectedReviewSchema>;

const collectedRepositorySchema = z.object({
  mine: z.array(collectedReviewSchema).default([]),
  marked_as_reviewer: z.array(collectedReviewSchema).default([]),
});

const collectedSchema = z.object({ tasks: z.unknown().optional(), code: z.unknown().optional() });

export interface WorkReaderOptions {
  python: string;
  personalSkillsDirectory: string;
  snapshotsDirectory: string;
  now: () => Date;
  run?: RunPython;
}

export interface WorkReader {
  latest: (projectPath: string) => WorkResponse;
  refresh: (projectPath: string) => Promise<WorkResponse>;
  cardIsNow: (projectPath: string, key: string, status: string) => void;
}

export function queueSkillOf(folders: SkillFolders, projectPath: string): string | null {
  if (!existsSync(join(projectPath, TEAM_ADAPTER))) return null;
  return skillDirectoryWith(folders, projectPath, QUEUE_SKILL, COLLECT_SCRIPT);
}

export function workReaderOptions(
  config: Pick<DaemonConfig, 'python' | 'personalSkillsDirectory' | 'dataDirectory'>,
  now: () => Date,
): WorkReaderOptions {
  return {
    python: config.python,
    personalSkillsDirectory: config.personalSkillsDirectory,
    snapshotsDirectory: join(config.dataDirectory, 'work'),
    now,
  };
}

export function createWorkReader(options: WorkReaderOptions): WorkReader {
  const run = options.run ?? pythonRunner(options.python);
  const saved = createSavedSnapshots(options.snapshotsDirectory, workSnapshotSchema);
  const running = new Map<string, Promise<WorkResponse>>();

  async function collect(projectPath: string, skill: string): Promise<WorkResponse> {
    let collected: z.infer<typeof collectedSchema>;
    try {
      const output = await run([join(skill, COLLECT_SCRIPT), ...COLLECTED_SOURCES], {
        cwd: projectPath,
        timeoutMs: COLLECT_TIMEOUT_MS,
      });
      collected = collectedSchema.parse(JSON.parse(output));
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown failure';
      throw new WorkCollectionFailed(`The queue skill did not answer as expected: ${reason}`, {
        cause: error,
      });
    }
    const snapshot = snapshotOf(collected, options.now().toISOString());
    saved.keep(projectPath, snapshot);
    return { available: true, snapshot };
  }

  return {
    latest(projectPath) {
      return {
        available: queueSkillOf(options, projectPath) !== null,
        snapshot: saved.latest(projectPath),
      };
    },

    cardIsNow(projectPath, key, status) {
      const snapshot = saved.latest(projectPath);
      if (!snapshot) return;
      saved.keep(projectPath, {
        ...snapshot,
        items: snapshot.items.map((item) => (item.key === key ? { ...item, status } : item)),
      });
    },

    refresh(projectPath) {
      const skill = queueSkillOf(options, projectPath);
      if (!skill) return Promise.resolve({ available: false, snapshot: null });
      const inFlight = running.get(projectPath);
      if (inFlight) return inFlight;
      const started = collect(projectPath, skill).finally(() => {
        running.delete(projectPath);
      });
      running.set(projectPath, started);
      return started;
    },
  };
}

function snapshotOf(collected: z.infer<typeof collectedSchema>, collectedAt: string): WorkSnapshot {
  const tasks = sourceOf(collected.tasks, collectedTasksSchema);
  const code = sourceOf(collected.code, z.record(z.string(), collectedRepositorySchema));
  return {
    collectedAt,
    board: {
      name: tasks.value?.list ?? null,
      columns: tasks.value?.board_coherence?.actual_board_columns ?? [],
    },
    items: tasks.value ? itemsOf(tasks.value) : [],
    reviews: code.value ? reviewsOf(code.value) : [],
    sources: { tasks: tasks.state, code: code.state },
    pendings: [
      ...(code.value ? reviewPendingsOf(code.value) : []),
      ...(tasks.value ? cardPendingsOf(tasks.value) : []),
    ],
  };
}

function sourceOf<T>(
  raw: unknown,
  schema: z.ZodType<T>,
): { state: WorkSourceState; value: T | null } {
  if (raw === undefined || unconfiguredSourceSchema.safeParse(raw).success) {
    return { state: { state: 'not_configured' }, value: null };
  }
  const failed = failedSourceSchema.safeParse(raw);
  if (failed.success) return { state: { state: 'error', message: failed.data.error }, value: null };
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      state: {
        state: 'error',
        message: 'The source answered in a format the panel does not know.',
      },
      value: null,
    };
  }
  return { state: { state: 'ok' }, value: parsed.data };
}

function itemsOf(tasks: z.infer<typeof collectedTasksSchema>): WorkItem[] {
  const todoKeys = new Set(tasks.todo.map((item) => item.key));
  const byKey = new Map<string, CollectedItem>();
  for (const item of [...tasks.todo, ...tasks.in_flight]) byKey.set(item.key, item);
  return [...byKey.values()].map((item) => ({
    key: item.key,
    title: item.title,
    status: item.status,
    url: item.url ?? null,
    parentKey: item.parent ?? null,
    hasDescription: item.has_description ?? null,
    updatedOn: item.updated_on ?? null,
    queue: todoKeys.has(item.key) ? 'todo' : 'in_flight',
    pendingSubtasks: item.pending_subtasks?.length ?? 0,
  }));
}

function reviewsOf(code: Record<string, z.infer<typeof collectedRepositorySchema>>): Review[] {
  return Object.entries(code).flatMap(([repository, reviews]) => [
    ...reviews.mine.map((review) => reviewOf(repository, review, 'mine')),
    ...reviews.marked_as_reviewer.map((review) => reviewOf(repository, review, 'reviewer')),
  ]);
}

function reviewOf(
  repository: string,
  review: z.infer<typeof collectedReviewSchema>,
  role: ReviewRole,
): Review {
  const cardKeys = cardsDeliveredBy(review);
  return {
    repository,
    number: review.number,
    title: review.title,
    branch: review.branch ?? null,
    url: review.url ?? null,
    draft: review.draft ?? null,
    pipeline: review.pipeline ?? null,
    role,
    ...(cardKeys.length === 0 ? {} : { cardKeys }),
  };
}

function cardsDeliveredBy(review: CollectedReview): string[] {
  const delivered = review.delivery_tasks ?? [];
  return delivered.length > 0 ? delivered : (review.cited_tasks ?? []);
}

const CHANGES_REQUESTED = 'requested_changes';
const PIPELINE_FAILED = 'failed';
const PIPELINE_GREEN = 'success';

function reviewPendingsOf(
  code: Record<string, z.infer<typeof collectedRepositorySchema>>,
): FoundPending[] {
  return Object.entries(code).flatMap(([repository, reviews]) => [
    ...reviews.mine.flatMap((review) =>
      kindsOfMine(review).map((kind) =>
        reviewPending(
          repository,
          review,
          kind,
          kind === 'open_threads' ? review.open_threads.length : null,
        ),
      ),
    ),
    ...reviews.marked_as_reviewer.map((review) =>
      reviewPending(repository, review, 'review_requested', null),
    ),
  ]);
}

function kindsOfMine(review: CollectedReview): PendingKind[] {
  const changesRequested = review.merge_state === CHANGES_REQUESTED;
  const readyToMerge =
    review.draft !== true &&
    review.approved_by.length > 0 &&
    review.pipeline === PIPELINE_GREEN &&
    review.conflicts !== true &&
    !changesRequested;
  return [
    ...(review.open_threads.length > 0 ? ['open_threads' as const] : []),
    ...(changesRequested ? ['changes_requested' as const] : []),
    ...(review.pipeline === PIPELINE_FAILED ? ['pipeline_failed' as const] : []),
    ...(review.conflicts === true ? ['conflicts' as const] : []),
    ...(readyToMerge ? ['ready_to_merge' as const] : []),
  ];
}

function reviewPending(
  repository: string,
  review: CollectedReview,
  kind: PendingKind,
  count: number | null,
): FoundPending {
  return {
    id: `code:${kind}:${repository}:${String(review.number)}`,
    source: 'code',
    kind,
    reference: `#${String(review.number)}`,
    title: review.title,
    url: review.url ?? null,
    count,
    detail: null,
  };
}

function cardPendingsOf(tasks: z.infer<typeof collectedTasksSchema>): FoundPending[] {
  const toMove = z.array(cardToMoveSchema).safeParse(tasks.cards_to_move);
  return [
    ...tasks.rejected.map((card) =>
      cardPending('card_rejected', card.key, card.title, card.url ?? null, null),
    ),
    ...(toMove.success ? toMove.data : []).map((card) =>
      cardPending('card_to_move', card.key, card.title, null, card.why ?? null),
    ),
  ];
}

function cardPending(
  kind: PendingKind,
  key: string,
  title: string,
  url: string | null,
  detail: string | null,
): FoundPending {
  return {
    id: `tasks:${kind}:${key}`,
    source: 'tasks',
    kind,
    reference: key,
    title,
    url,
    count: null,
    detail,
  };
}
