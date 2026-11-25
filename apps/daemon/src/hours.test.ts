import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type HoursCardsResponse,
  type HoursLogged,
  type HoursPreview,
  WORKSPACE_STREAM,
} from '@crowd-control/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import {
  closePlanningServices,
  type PlanningService,
  startPlanningService,
} from './planning-fixtures.ts';

const HOURS_TOKEN = 'hours-fixture-token-0123456789';
const ENTRY = {
  hoursCard: 'SHOP-3',
  hours: 1.5,
  description: 'Built the supplier form',
  start: '2026-11-25T09:00',
};

afterEach(closePlanningServices);

function hoursPath(service: PlanningService, rest: string): string {
  return `/api/projects/${service.projectId}/work/items/SHOP-3/hours/${rest}`;
}

function posted(service: PlanningService): string[] {
  const file = join(service.project.path, '.claude', 'hours-posted.json');
  return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : [];
}

function loggedEvents(service: PlanningService) {
  return service.bench.store
    .readStream(WORKSPACE_STREAM, 0)
    .filter((event) => event.type === 'hours.logged');
}

async function preview(service: PlanningService, body: object = ENTRY): Promise<HoursPreview> {
  const answer = await service.request('POST', hoursPath(service, 'preview'), body);
  expect(answer.status).toBe(200);
  return answer.body as HoursPreview;
}

describe('the cards an entry can go to', () => {
  it("the card of the delivery is suggested, next to what the skill finds by the card's key", async () => {
    const service = await startPlanningService();
    const answer = (await service.request('GET', hoursPath(service, 'cards')))
      .body as HoursCardsResponse;
    expect(answer).toMatchObject({ available: true, suggested: 'SHOP-3', problem: null });
    expect(answer.cards.map((card) => card.id)).toEqual(['SHOP-3', '86hours7']);
    expect(answer.workedSince).toBe(new Date('2026-11-24T14:45').toISOString());
  });

  it('a project without the time tracking skill says so', async () => {
    const service = await startPlanningService();
    rmSync(join(service.project.path, '.claude', 'skills', 'log-time'), { recursive: true });
    const answer = (await service.request('GET', hoursPath(service, 'cards')))
      .body as HoursCardsResponse;
    expect(answer.available).toBe(false);
  });
});

describe('logging hours', () => {
  it('checking an entry shows what is already logged and posts nothing', async () => {
    const service = await startPlanningService();
    const checked = await preview(service);
    expect(checked).toMatchObject({
      hoursCard: 'SHOP-3',
      hours: 1.5,
      description: 'Built the supplier form',
      start: '2026-11-25T09:00',
    });
    expect(checked.alreadyLogged.map((entry) => entry.description)).toEqual([
      'Form layout',
      'Validation',
    ]);
    expect(posted(service)).toEqual([]);
    expect(
      existsSync(join(service.project.path, '.claude', 'skills', 'log-time', '__pycache__')),
    ).toBe(false);
  });

  it('an entry that was never checked is refused, and nothing is posted', async () => {
    const service = await startPlanningService();
    const answer = await service.request('POST', hoursPath(service, 'log'), {
      ...ENTRY,
      previewId: 'made-up',
    });
    expect(answer.status).toBe(400);
    expect(posted(service)).toEqual([]);
  });

  it('an entry changed after it was checked is refused, and nothing is posted', async () => {
    const service = await startPlanningService();
    const { previewId } = await preview(service);
    const answer = await service.request('POST', hoursPath(service, 'log'), {
      ...ENTRY,
      hours: 8,
      previewId,
    });
    expect(answer.status).toBe(400);
    expect(posted(service)).toEqual([]);
  });

  it('a checked entry is logged once, read back, and recorded in the log', async () => {
    const service = await startPlanningService();
    const { previewId } = await preview(service);
    const answer = await service.request('POST', hoursPath(service, 'log'), {
      ...ENTRY,
      previewId,
    });
    expect(answer.body as HoursLogged).toEqual({
      logged: true,
      entry: { at: '2026-11-25T09:00', hours: 1.5, description: 'Built the supplier form' },
    });
    expect(posted(service)).toHaveLength(1);
    expect(loggedEvents(service).map((event) => event.payload)).toEqual([
      {
        projectId: service.projectId,
        cardKey: 'SHOP-3',
        hoursCard: 'SHOP-3',
        hours: 1.5,
        description: 'Built the supplier form',
        logged: true,
      },
    ]);
    const again = await service.request('POST', hoursPath(service, 'log'), { ...ENTRY, previewId });
    expect(again.status).toBe(400);
    expect(posted(service)).toHaveLength(1);
  });

  it('an entry the skill refuses comes back with its words', async () => {
    const service = await startPlanningService();
    const answer = await service.request('POST', hoursPath(service, 'preview'), {
      ...ENTRY,
      hours: 13,
    });
    expect(answer).toEqual({
      status: 400,
      body: { error: 'refused', message: '13.0h fora do razoável para um lançamento' },
    });
  });

  it('the key of the time tracker never leaves the bridge, not even in an error', async () => {
    const service = await startPlanningService();
    writeFileSync(join(service.project.path, '.env.fixture'), `HOURS_TOKEN=${HOURS_TOKEN}\n`, {
      flag: 'a',
    });
    writeFileSync(join(service.project.path, '.claude', 'hours-leaks'), '');
    const answer = await service.request('POST', hoursPath(service, 'preview'), ENTRY);
    expect(answer.status).toBe(400);
    expect(JSON.stringify(answer.body)).not.toContain(HOURS_TOKEN);
    expect(JSON.stringify(answer.body)).toContain('•••');
    expect(JSON.stringify(service.bench.store.readAfter(0))).not.toContain(HOURS_TOKEN);
  });

  it('logging hours from another site is refused even with the cookie', async () => {
    const service = await startPlanningService();
    const { previewId } = await preview(service);
    const answer = await service.request(
      'POST',
      hoursPath(service, 'log'),
      { ...ENTRY, previewId },
      { origin: 'https://evil.example' },
    );
    expect(answer.status).toBe(403);
    expect(posted(service)).toEqual([]);
  });

  it.each([
    ['GET', 'cards'],
    ['POST', 'preview'],
    ['POST', 'log'],
  ] as const)('%s %s without the installation cookie is refused', async (method, rest) => {
    const service = await startPlanningService();
    const answer = await service.request(method, hoursPath(service, rest), ENTRY, { cookie: '' });
    expect(answer.status).toBe(401);
  });
});
