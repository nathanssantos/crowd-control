import { fileURLToPath } from 'node:url';
import {
  CARD_KEY_PATTERN,
  type DeleteHoursBody,
  type HoursCard,
  hoursCardSchema,
  type HoursCardsResponse,
  type HoursDeleted,
  hoursDeletedSchema,
  type HoursDeletionBody,
  type HoursDeletionPreview,
  hoursDeletionPreviewSchema,
  type HoursEntryBody,
  type HoursLogged,
  hoursLoggedSchema,
  type HoursPreview,
  hoursPreviewSchema,
  type LoggedHours,
  type LogHoursBody,
  TIME_ENTRY_ID_PATTERN,
} from '@crowd-control/protocol';
import { z } from 'zod';
import type { Board } from './board.ts';
import type { DaemonConfig } from './config.ts';
import type { Planning } from './planning.ts';
import { NotFound, Refused, type WorkspaceEvent } from './session-manager.ts';
import { pythonRunner, type RunPython, skillDirectoryWith } from './skill-files.ts';
import { WorkCollectionFailed } from './work.ts';

const BRIDGE_TIMEOUT_MS = 1000 * 90; // 90 s
const PREVIEW_LIFETIME_MS = 1000 * 60 * 15; // 15 min
const MS_PER_HOUR = 1000 * 60 * 60; // 1 h
const LOG_TIME_SKILL = 'log-time';
const LOG_TIME_SCRIPT = 'log_time.py';
const NO_START = '-';

class HoursFailed extends WorkCollectionFailed {}

const refusedSchema = z.object({ refused: z.string() });
const failedSchema = z.object({ failed: z.string() });
const cardsSchema = z.object({ cards: z.array(hoursCardSchema) });

export interface HoursManager {
  projectPath: (projectId: string) => string;
  recordWorkspaceEvent: (event: WorkspaceEvent) => void;
}

export interface HoursOptions {
  python: string;
  personalSkillsDirectory: string;
  bridgeScript: string;
  board: Pick<Board, 'read' | 'hours'>;
  planning: Pick<Planning, 'workedMinutesOf'>;
  manager: HoursManager;
  now: () => Date;
  newId: () => string;
  run?: RunPython;
}

export interface Hours {
  cards: (projectId: string, key: string) => Promise<HoursCardsResponse>;
  preview: (projectId: string, key: string, body: HoursEntryBody) => Promise<HoursPreview>;
  log: (projectId: string, key: string, body: LogHoursBody) => Promise<HoursLogged>;
  previewDeletion: (
    projectId: string,
    key: string,
    entryId: string,
    body: HoursDeletionBody,
  ) => Promise<HoursDeletionPreview>;
  deleteEntry: (
    projectId: string,
    key: string,
    entryId: string,
    body: DeleteHoursBody,
  ) => Promise<HoursDeleted>;
}

interface Expiring {
  expiresAt: number;
}

interface Previewed extends Expiring {
  projectId: string;
  key: string;
  body: HoursEntryBody;
}

interface DeletionPreviewed extends Expiring {
  projectId: string;
  key: string;
  hoursCard: string;
  entryId: string;
}

export function hoursOptions(
  config: Pick<DaemonConfig, 'python' | 'personalSkillsDirectory'>,
): Pick<HoursOptions, 'python' | 'personalSkillsDirectory' | 'bridgeScript'> {
  return {
    python: config.python,
    personalSkillsDirectory: config.personalSkillsDirectory,
    bridgeScript: fileURLToPath(new URL('../bridge/time_entry.py', import.meta.url)),
  };
}

function sameEntry(one: HoursEntryBody, other: HoursEntryBody): boolean {
  return (
    one.hoursCard === other.hoursCard &&
    one.hours === other.hours &&
    one.description.trim() === other.description.trim() &&
    one.start === other.start
  );
}

function endOfLastEntry(entries: LoggedHours[]): string | null {
  const ends = entries.flatMap((entry) => {
    const start = entry.at === null ? Number.NaN : Date.parse(entry.at);
    return Number.isNaN(start) ? [] : [start + entry.hours * MS_PER_HOUR];
  });
  return ends.length === 0 ? null : new Date(Math.max(...ends)).toISOString();
}

export function createHours(options: HoursOptions): Hours {
  const run = options.run ?? pythonRunner(options.python);
  const previews = new Map<string, Previewed>();
  const deletionPreviews = new Map<string, DeletionPreviewed>();
  const posting = new Set<string>();

  function logTimeOf(
    projectId: string,
    key: string,
  ): { projectPath: string; skill: string | null } {
    if (!CARD_KEY_PATTERN.test(key)) throw new NotFound('card');
    const projectPath = options.manager.projectPath(projectId);
    return {
      projectPath,
      skill: skillDirectoryWith(options, projectPath, LOG_TIME_SKILL, LOG_TIME_SCRIPT),
    };
  }

  function deletionOf(
    projectId: string,
    key: string,
    entryId: string,
  ): { projectPath: string; skill: string } {
    const { projectPath, skill } = logTimeOf(projectId, key);
    if (!skill) throw new NotFound('time tracking skill');
    if (!TIME_ENTRY_ID_PATTERN.test(entryId)) throw new NotFound('time entry');
    return { projectPath, skill };
  }

  async function ask<T>(
    projectPath: string,
    argumentsList: string[],
    schema: z.ZodType<T>,
  ): Promise<T> {
    let told: unknown;
    try {
      told = JSON.parse(
        await run(['-I', options.bridgeScript, ...argumentsList], {
          cwd: projectPath,
          timeoutMs: BRIDGE_TIMEOUT_MS,
        }),
      );
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown failure';
      throw new HoursFailed(`The time tracking skill did not answer as expected: ${reason}`, {
        cause: error,
      });
    }
    const refused = refusedSchema.safeParse(told);
    if (refused.success) throw new Refused(refused.data.refused);
    const failed = failedSchema.safeParse(told);
    if (failed.success) throw new HoursFailed(failed.data.failed);
    const parsed = schema.safeParse(told);
    if (!parsed.success) {
      throw new HoursFailed(
        'The time tracking skill answered in a format the panel does not know.',
      );
    }
    return parsed.data;
  }

  function entryArguments(body: HoursEntryBody): string[] {
    return [body.hoursCard, String(body.hours), body.description.trim(), body.start ?? NO_START];
  }

  function forgetExpired<T extends Expiring>(checked: Map<string, T>): void {
    const now = options.now().getTime();
    for (const [id, previewed] of checked) if (previewed.expiresAt < now) checked.delete(id);
  }

  function expiresAt(): number {
    return options.now().getTime() + PREVIEW_LIFETIME_MS;
  }

  return {
    async cards(projectId, key) {
      const { projectPath, skill } = logTimeOf(projectId, key);
      if (!skill) {
        return {
          available: false,
          suggested: null,
          cards: [],
          workedMinutes: 0,
          workedSince: null,
          problem: null,
        };
      }
      const [reading, logged] = await Promise.all([
        options.board.read(projectPath, key),
        options.board.hours(projectPath, key),
      ]);
      let found: HoursCard[] = [];
      let problem: string | null = null;
      try {
        found = (await ask(projectPath, [skill, 'cards', key], cardsSchema)).cards;
      } catch (error) {
        problem = error instanceof Error ? error.message : 'unknown failure';
      }
      const suggested = reading.hoursCard ?? (found.length === 1 ? (found[0]?.id ?? null) : null);
      const cards =
        suggested === null || found.some((card) => card.id === suggested)
          ? found
          : [
              {
                id: suggested,
                name: reading.card ? `${reading.card.key} - ${reading.card.title}` : suggested,
                status: reading.card?.status ?? null,
                url: reading.card?.url ?? null,
              },
              ...found,
            ];
      const workedSince = endOfLastEntry(logged.entries);
      return {
        available: true,
        suggested,
        cards,
        workedMinutes: options.planning.workedMinutesOf(
          projectId,
          key,
          reading.card?.url ?? null,
          workedSince,
        ),
        workedSince,
        problem,
      };
    },

    async preview(projectId, key, body) {
      const { projectPath, skill } = logTimeOf(projectId, key);
      if (!skill) throw new NotFound('time tracking skill');
      const told = await ask(
        projectPath,
        [skill, 'preview', ...entryArguments(body)],
        hoursPreviewSchema.omit({ previewId: true }),
      );
      forgetExpired(previews);
      const previewId = options.newId();
      previews.set(previewId, { projectId, key, body, expiresAt: expiresAt() });
      return { ...told, previewId };
    },

    async log(projectId, key, body) {
      const { projectPath, skill } = logTimeOf(projectId, key);
      if (!skill) throw new NotFound('time tracking skill');
      forgetExpired(previews);
      const previewed = previews.get(body.previewId);
      const checked =
        previewed?.projectId === projectId &&
        previewed.key === key &&
        sameEntry(previewed.body, body);
      if (!checked) {
        throw new Refused('Check the entry again before logging it: what was checked changed.');
      }
      const card = `${projectId}\u0000${body.hoursCard}`;
      if (posting.has(card)) throw new Refused('An entry is already being logged on this card.');
      posting.add(card);
      previews.delete(body.previewId);
      try {
        const told = await ask(
          projectPath,
          [skill, 'log', ...entryArguments(body)],
          hoursLoggedSchema,
        );
        options.manager.recordWorkspaceEvent({
          type: 'hours.logged',
          payload: {
            projectId,
            cardKey: key,
            hoursCard: body.hoursCard,
            hours: body.hours,
            description: body.description.trim(),
            logged: told.logged,
          },
        });
        return told;
      } finally {
        posting.delete(card);
      }
    },

    async previewDeletion(projectId, key, entryId, body) {
      const { projectPath, skill } = deletionOf(projectId, key, entryId);
      const told = await ask(
        projectPath,
        [skill, 'delete-preview', body.hoursCard, entryId],
        hoursDeletionPreviewSchema.omit({ previewId: true }),
      );
      forgetExpired(deletionPreviews);
      const previewId = options.newId();
      deletionPreviews.set(previewId, {
        projectId,
        key,
        hoursCard: body.hoursCard,
        entryId,
        expiresAt: expiresAt(),
      });
      return { ...told, previewId };
    },

    async deleteEntry(projectId, key, entryId, body) {
      const { projectPath, skill } = deletionOf(projectId, key, entryId);
      forgetExpired(deletionPreviews);
      const previewed = deletionPreviews.get(body.previewId);
      const checked =
        previewed?.projectId === projectId &&
        previewed.key === key &&
        previewed.entryId === entryId;
      if (!checked) {
        throw new Refused(
          'Check the entry again before deleting it: this deletion was not checked.',
        );
      }
      deletionPreviews.delete(body.previewId);
      const told = await ask(
        projectPath,
        [skill, 'delete', previewed.hoursCard, entryId],
        hoursDeletedSchema,
      );
      options.manager.recordWorkspaceEvent({
        type: 'hours.deleted',
        payload: {
          projectId,
          cardKey: key,
          hoursCard: previewed.hoursCard,
          entryId,
          at: told.entry.at,
          hours: told.entry.hours,
          description: told.entry.description,
          deleted: told.deleted,
        },
      });
      return told;
    },
  };
}
