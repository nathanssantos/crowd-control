import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type HoursDeleted,
  type HoursDeletionPreview,
  type HoursPreview,
  WORKSPACE_STREAM,
  type WorkItemHours,
} from '@crowd-control/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import {
  closePlanningServices,
  type PlanningService,
  startPlanningService,
} from './planning-fixtures.ts';
import { createWorkProject } from './work-fixtures.ts';

const HOURS_TOKEN = 'hours-fixture-token-0123456789';
const FORM_LAYOUT = {
  id: '1',
  at: '2026-11-24T09:00',
  hours: 1.5,
  description: 'Form layout',
};
const ON_THE_CARD = { hoursCard: 'SHOP-3' };
const CANNOT_DELETE = 'a skill de horas deste projeto ainda não sabe apagar';
const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

afterEach(closePlanningServices);

function cardPath(service: PlanningService, rest: string): string {
  return `/api/projects/${service.projectId}/work/items/SHOP-3/${rest}`;
}

function entryPath(service: PlanningService, entryId: string, rest: string): string {
  return cardPath(service, `hours/entries/${entryId}/${rest}`);
}

function deletedIds(service: PlanningService): string[] {
  const file = join(service.project.path, '.claude', 'hours-deleted.json');
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as string[]) : [];
}

function deletedEvents(service: PlanningService) {
  return service.bench.store
    .readStream(WORKSPACE_STREAM, 0)
    .filter((event) => event.type === 'hours.deleted')
    .map((event) => event.payload);
}

async function previewDeletion(
  service: PlanningService,
  entryId = FORM_LAYOUT.id,
): Promise<HoursDeletionPreview> {
  const answer = await service.request(
    'POST',
    entryPath(service, entryId, 'delete-preview'),
    ON_THE_CARD,
  );
  expect(answer.status).toBe(200);
  return answer.body as HoursDeletionPreview;
}

function deleteEntry(service: PlanningService, entryId: string, previewId: string) {
  return service.request('POST', entryPath(service, entryId, 'delete'), { previewId });
}

async function hoursOnTheCard(service: PlanningService): Promise<WorkItemHours> {
  return (await service.request('GET', cardPath(service, 'hours'))).body as WorkItemHours;
}

describe('deleting an entry', () => {
  it('the dry run names the entry as the skill reads it, and deletes nothing', async () => {
    const service = await startPlanningService();
    const checked = await previewDeletion(service);
    expect(checked).toEqual({
      previewId: expect.any(String) as string,
      hoursCard: 'SHOP-3',
      entry: FORM_LAYOUT,
    });
    expect(deletedIds(service)).toEqual([]);
  });

  it('a checked deletion deletes the entry once, reads the card back and records it', async () => {
    const service = await startPlanningService();
    const { previewId } = await previewDeletion(service);
    const answer = await deleteEntry(service, FORM_LAYOUT.id, previewId);
    expect(answer.body as HoursDeleted).toEqual({ deleted: true, entry: FORM_LAYOUT });
    expect(deletedIds(service)).toEqual(['1']);
    expect(deletedEvents(service)).toEqual([
      {
        projectId: service.projectId,
        cardKey: 'SHOP-3',
        hoursCard: 'SHOP-3',
        entryId: '1',
        at: '2026-11-24T09:00',
        hours: 1.5,
        description: 'Form layout',
        deleted: true,
      },
    ]);
    const again = await deleteEntry(service, FORM_LAYOUT.id, previewId);
    expect(again.status).toBe(400);
    expect(deletedIds(service)).toEqual(['1']);
    const left = await hoursOnTheCard(service);
    expect(left.entries.map((entry) => entry.id)).toEqual(['2']);
    expect(left.canDelete).toBe(true);
  });

  it('a deletion that was never checked is refused, and nothing is deleted', async () => {
    const service = await startPlanningService();
    const answer = await deleteEntry(service, FORM_LAYOUT.id, 'made-up');
    expect(answer.status).toBe(400);
    expect(deletedIds(service)).toEqual([]);
  });

  it('the check of one entry does not delete another', async () => {
    const service = await startPlanningService();
    const { previewId } = await previewDeletion(service, '1');
    const answer = await deleteEntry(service, '2', previewId);
    expect(answer.status).toBe(400);
    expect(deletedIds(service)).toEqual([]);
  });

  it('the check made from one card does not delete from the page of another card', async () => {
    const service = await startPlanningService();
    const { previewId } = await previewDeletion(service);
    const answer = await service.request(
      'POST',
      `/api/projects/${service.projectId}/work/items/SHOP-4/hours/entries/1/delete`,
      { previewId },
    );
    expect(answer.status).toBe(400);
    expect(deletedIds(service)).toEqual([]);
  });

  it('the check made in one project does not delete in another project', async () => {
    const service = await startPlanningService();
    const other = createWorkProject();
    const otherId = service.manager.registerProject(other.path, 'Other').id;
    const { previewId } = await previewDeletion(service);
    const answer = await service.request(
      'POST',
      `/api/projects/${otherId}/work/items/SHOP-3/hours/entries/1/delete`,
      { previewId },
    );
    expect(answer.status).toBe(400);
    expect(deletedIds(service)).toEqual([]);
    expect(existsSync(join(other.path, '.claude', 'hours-deleted.json'))).toBe(false);
  });

  it('a check is used once, even when the entry stayed on the card', async () => {
    const service = await startPlanningService();
    service.project.mark('hours-keeps-deleted');
    const { previewId } = await previewDeletion(service);
    expect((await deleteEntry(service, FORM_LAYOUT.id, previewId)).status).toBe(200);
    expect((await deleteEntry(service, FORM_LAYOUT.id, previewId)).status).toBe(400);
    expect(deletedEvents(service)).toHaveLength(1);
  });

  it('the check of an entry to log does not delete anything', async () => {
    const service = await startPlanningService();
    const logged = await service.request('POST', cardPath(service, 'hours/preview'), {
      hoursCard: 'SHOP-3',
      hours: 1,
      description: 'Built the supplier form',
      start: null,
    });
    const answer = await deleteEntry(
      service,
      FORM_LAYOUT.id,
      (logged.body as HoursPreview).previewId,
    );
    expect(answer.status).toBe(400);
    expect(deletedIds(service)).toEqual([]);
  });

  it('a check older than 15 minutes is refused, and nothing is deleted', async () => {
    let clock = new Date('2026-11-25T18:00:00.000Z').getTime();
    const service = await startPlanningService({ now: () => new Date(clock) });
    const { previewId } = await previewDeletion(service);
    clock += FIFTEEN_MINUTES_MS + 1;
    const answer = await deleteEntry(service, FORM_LAYOUT.id, previewId);
    expect(answer.status).toBe(400);
    expect(deletedIds(service)).toEqual([]);
  });

  it('a check still within 15 minutes deletes', async () => {
    let clock = new Date('2026-11-25T18:00:00.000Z').getTime();
    const service = await startPlanningService({ now: () => new Date(clock) });
    const { previewId } = await previewDeletion(service);
    clock += FIFTEEN_MINUTES_MS;
    const answer = await deleteEntry(service, FORM_LAYOUT.id, previewId);
    expect(answer.status).toBe(200);
    expect(deletedIds(service)).toEqual(['1']);
  });

  it('an entry that is not on the card comes back with the words of the skill', async () => {
    const service = await startPlanningService();
    const answer = await service.request(
      'POST',
      entryPath(service, '999', 'delete-preview'),
      ON_THE_CARD,
    );
    expect(answer).toEqual({
      status: 400,
      body: {
        error: 'refused',
        message:
          'o lançamento 999 não está entre os seus lançamentos do card SHOP-3: nada foi apagado',
      },
    });
  });

  it('an entry id the tracker could not have is not found, and the skill is not asked', async () => {
    const service = await startPlanningService();
    const answer = await service.request(
      'POST',
      entryPath(service, '-1', 'delete-preview'),
      ON_THE_CARD,
    );
    expect(answer.status).toBe(404);
  });

  it('a failure before the delete comes back with the skill saying nothing was deleted', async () => {
    const service = await startPlanningService();
    service.project.mark('hours-fails-before-delete');
    const answer = await service.request(
      'POST',
      entryPath(service, FORM_LAYOUT.id, 'delete-preview'),
      ON_THE_CARD,
    );
    expect(answer).toEqual({
      status: 400,
      body: {
        error: 'refused',
        message: 'GET /team/1/time_entries?task_id=SHOP-3 → 503: nada foi apagado',
      },
    });
    expect(deletedIds(service)).toEqual([]);
  });

  it('a failure after the delete comes back with the skill asking to check the tracker', async () => {
    const service = await startPlanningService();
    const { previewId } = await previewDeletion(service);
    service.project.mark('hours-fails-after-delete');
    const answer = await deleteEntry(service, FORM_LAYOUT.id, previewId);
    expect(answer.status).toBe(400);
    expect((answer.body as { message: string }).message).toMatch(
      /: o lançamento pode já ter sido apagado: confira no controle de horas antes de tentar de novo$/,
    );
    expect(deletedIds(service)).toEqual(['1']);
    const again = await deleteEntry(service, FORM_LAYOUT.id, previewId);
    expect(again.status).toBe(400);
  });

  it('an entry still on the card after the delete is not confirmed', async () => {
    const service = await startPlanningService();
    service.project.mark('hours-keeps-deleted');
    const { previewId } = await previewDeletion(service);
    const answer = await deleteEntry(service, FORM_LAYOUT.id, previewId);
    expect(answer.body as HoursDeleted).toEqual({ deleted: false, entry: FORM_LAYOUT });
    expect(deletedEvents(service)).toMatchObject([{ entryId: '1', deleted: false }]);
  });

  it('a skill that cannot delete yet says so, and the hours tell the screen to offer nothing', async () => {
    const service = await startPlanningService();
    service.project.mark('hours-without-delete');
    const answer = await service.request(
      'POST',
      entryPath(service, FORM_LAYOUT.id, 'delete-preview'),
      ON_THE_CARD,
    );
    expect(answer).toEqual({ status: 400, body: { error: 'refused', message: CANNOT_DELETE } });
    expect((await hoursOnTheCard(service)).canDelete).toBe(false);
    const logged = await service.request('POST', cardPath(service, 'hours/preview'), {
      hoursCard: 'SHOP-3',
      hours: 1,
      description: 'Built the supplier form',
      start: null,
    });
    expect((logged.body as HoursPreview).canDelete).toBe(false);
    expect((logged.body as HoursPreview).alreadyLogged.map((entry) => entry.id)).toEqual([
      '1',
      '2',
    ]);
  });

  it('a skill that deletes says so in the hours and in the check of an entry to log', async () => {
    const service = await startPlanningService();
    expect((await hoursOnTheCard(service)).canDelete).toBe(true);
    const logged = await service.request('POST', cardPath(service, 'hours/preview'), {
      hoursCard: 'SHOP-3',
      hours: 1,
      description: 'Built the supplier form',
      start: null,
    });
    expect((logged.body as HoursPreview).canDelete).toBe(true);
  });

  it('the key of the time tracker never leaves the bridge in a deletion', async () => {
    const service = await startPlanningService();
    writeFileSync(join(service.project.path, '.env.fixture'), `HOURS_TOKEN=${HOURS_TOKEN}\n`, {
      flag: 'a',
    });
    service.project.mark('hours-leaks');
    const answer = await service.request(
      'POST',
      entryPath(service, FORM_LAYOUT.id, 'delete-preview'),
      ON_THE_CARD,
    );
    expect(answer.status).toBe(400);
    expect(JSON.stringify(answer.body)).not.toContain(HOURS_TOKEN);
    expect(JSON.stringify(answer.body)).toContain('•••');
    expect(JSON.stringify(service.bench.store.readAfter(0))).not.toContain(HOURS_TOKEN);
  });

  it('deleting from another site is refused even with the cookie', async () => {
    const service = await startPlanningService();
    const { previewId } = await previewDeletion(service);
    const answer = await service.request(
      'POST',
      entryPath(service, FORM_LAYOUT.id, 'delete'),
      { previewId },
      { origin: 'https://evil.example' },
    );
    expect(answer.status).toBe(403);
    expect(deletedIds(service)).toEqual([]);
  });

  it.each(['delete-preview', 'delete'])(
    'POST %s without the installation cookie is refused',
    async (rest) => {
      const service = await startPlanningService();
      const answer = await service.request(
        'POST',
        entryPath(service, FORM_LAYOUT.id, rest),
        { ...ON_THE_CARD, previewId: 'any' },
        { cookie: '' },
      );
      expect(answer.status).toBe(401);
    },
  );
});
