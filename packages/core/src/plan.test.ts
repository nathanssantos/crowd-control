import type {
  DomainEvent,
  EventEnvelope,
  PlannableItem,
  PlanState,
  StatusCategory,
} from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import {
  applyToPlan,
  emptyPlan,
  hoursToSuggest,
  planLayout,
  previousWorkingDay,
  typicalWork,
  upcomingDays,
  workedMinutes,
} from './plan.ts';

const MONDAY = '2026-11-23';
const TUESDAY = '2026-11-24';
const WEDNESDAY = '2026-11-25';

function planOf(events: DomainEvent[]): PlanState {
  return events
    .map((event, index): EventEnvelope => ({
      ...event,
      id: index + 1,
      at: '2026-11-25T12:00:00.000Z',
      stream: 'workspace',
    }))
    .reduce(applyToPlan, emptyPlan());
}

const day = (on: string | null, itemKeys: string[]): DomainEvent => ({
  type: 'plan.day_ordered',
  payload: { day: on, itemKeys },
});

const estimated = (itemKey: string, minutes: number | null): DomainEvent => ({
  type: 'plan.estimated',
  payload: { itemKey, minutes },
});

function item(
  reference: string,
  category: StatusCategory = 'todo',
  extra: Partial<PlannableItem> = {},
): PlannableItem {
  const id = `tasks:${reference}`;
  return {
    id,
    source: 'tasks',
    kind: 'task',
    reference,
    title: `Card ${reference}`,
    url: null,
    status: { raw: category, category },
    parentId: null,
    updatedAt: null,
    due: null,
    boardKey: reference,
    projectId: 'p1',
    connector: 'skills-bridge',
    key: `p1/skills-bridge/${id}`,
    workedMinutes: 0,
    ...extra,
  };
}

const key = (reference: string) => `p1/skills-bridge/tasks:${reference}`;

describe('the plan', () => {
  it('moving an item to a day takes it out of the day it was in', () => {
    const plan = planOf([day(MONDAY, [key('A'), key('B')]), day(TUESDAY, [key('A')])]);
    expect(plan.days).toEqual({ [MONDAY]: [key('B')], [TUESDAY]: [key('A')] });
  });

  it('the order sent for a day replaces the order the day had', () => {
    const plan = planOf([day(MONDAY, [key('A'), key('B')]), day(MONDAY, [key('B'), key('A')])]);
    expect(plan.days[MONDAY]).toEqual([key('B'), key('A')]);
  });

  it('an item left out of the new order of its day leaves the plan', () => {
    const plan = planOf([day(MONDAY, [key('A'), key('B')]), day(MONDAY, [key('B')])]);
    expect(plan.days).toEqual({ [MONDAY]: [key('B')] });
  });

  it('an item taken out of the plan leaves every day', () => {
    const plan = planOf([day(MONDAY, [key('A')]), day(null, [key('A')])]);
    expect(plan.days).toEqual({});
  });

  it("the person's estimate is kept until it is cleared", () => {
    expect(planOf([estimated(key('A'), 90)]).estimates).toEqual({ [key('A')]: 90 });
    expect(planOf([estimated(key('A'), 90), estimated(key('A'), null)]).estimates).toEqual({});
  });
});

describe('the days on the screen', () => {
  it('the next days skip the weekend', () => {
    expect(upcomingDays('2026-11-27', 3)).toEqual(['2026-11-27', '2026-11-30', '2026-12-01']);
  });

  it('today is shown even on a weekend', () => {
    expect(upcomingDays('2026-11-28', 2)).toEqual(['2026-11-28', '2026-11-30']);
  });

  it('the working day before a Monday is the Friday', () => {
    expect(previousWorkingDay('2026-11-30')).toBe('2026-11-27');
  });
});

describe('the layout of the plan', () => {
  const typical = { p1: { minutes: 120, measuredItems: 3 } };

  it('the plan survives a read that changes the status of its items', () => {
    const plan = planOf([day(WEDNESDAY, [key('A')])]);
    const before = planLayout({
      plan,
      items: [item('A', 'todo')],
      typical,
      today: WEDNESDAY,
      horizon: 3,
    });
    const after = planLayout({
      plan,
      items: [item('A', 'in_review')],
      typical,
      today: WEDNESDAY,
      horizon: 3,
    });
    expect(before.days[0]?.entries.map((entry) => entry.key)).toEqual([key('A')]);
    expect(after.days[0]?.entries[0]?.item?.status.category).toBe('in_review');
  });

  it('an item that left the last read stays in its day, without its data', () => {
    const plan = planOf([day(WEDNESDAY, [key('GONE')])]);
    const layout = planLayout({ plan, items: [], typical, today: WEDNESDAY, horizon: 3 });
    expect(layout.days[0]?.entries).toEqual([
      {
        key: key('GONE'),
        item: null,
        plannedFor: WEDNESDAY,
        estimate: null,
        workedMinutes: 0,
        remainingMinutes: null,
      },
    ]);
  });

  it('an unfinished item of a past day is shown as late, a finished one is not', () => {
    const plan = planOf([day(MONDAY, [key('A'), key('B')])]);
    const layout = planLayout({
      plan,
      items: [item('A', 'in_progress'), item('B', 'done')],
      typical,
      today: WEDNESDAY,
      horizon: 3,
    });
    expect(layout.overdue.map((entry) => entry.key)).toEqual([key('A')]);
  });

  it("the person's number wins over the measured one, and what was worked comes off it", () => {
    const plan = planOf([day(WEDNESDAY, [key('A'), key('B')]), estimated(key('A'), 240)]);
    const layout = planLayout({
      plan,
      items: [item('A', 'todo', { workedMinutes: 60 }), item('B', 'todo', { workedMinutes: 200 })],
      typical,
      today: WEDNESDAY,
      horizon: 3,
    });
    const [first, second] = layout.days[0]?.entries ?? [];
    expect(first).toMatchObject({
      estimate: { minutes: 240, from: 'person' },
      remainingMinutes: 180,
    });
    expect(second).toMatchObject({
      estimate: { minutes: 120, from: 'measured' },
      remainingMinutes: 0,
    });
    expect(layout.days[0]?.remainingMinutes).toBe(180);
  });

  it('a review gets no measured estimate from the cards of the project', () => {
    const review = item('R', 'in_review', { kind: 'review', key: 'p1/skills-bridge/code:r#1' });
    const plan = planOf([day(WEDNESDAY, [review.key])]);
    const layout = planLayout({ plan, items: [review], typical, today: WEDNESDAY, horizon: 3 });
    expect(layout.days[0]?.entries[0]?.estimate).toBeNull();
    expect(layout.days[0]?.unestimated).toBe(1);
  });

  it('what is not planned comes in progress first, and never what is done or planned', () => {
    const plan = planOf([day(WEDNESDAY, [key('P')])]);
    const layout = planLayout({
      plan,
      items: [item('T', 'todo'), item('D', 'done'), item('I', 'in_progress'), item('P')],
      typical: {},
      today: WEDNESDAY,
      horizon: 3,
    });
    expect(layout.unplanned.map((entry) => entry.item?.reference)).toEqual(['I', 'T']);
  });

  it('a day planned past the days on the screen is kept apart', () => {
    const plan = planOf([day('2026-12-10', [key('A')])]);
    const layout = planLayout({ plan, items: [item('A')], typical, today: WEDNESDAY, horizon: 3 });
    expect(layout.later.map((entry) => entry.plannedFor)).toEqual(['2026-12-10']);
  });
});

describe('measured work', () => {
  const turns = [
    { at: '2026-11-24T10:00:00.000Z', durationMs: 30 * 60_000 },
    { at: '2026-11-25T10:00:00.000Z', durationMs: 45 * 60_000 },
  ];

  it('the worked time of an item is the time of the turns of the sessions that cite it', () => {
    expect(workedMinutes(turns)).toBe(75);
  });

  it('only the turns after the last entry count for a new entry', () => {
    expect(workedMinutes(turns, '2026-11-24T12:00:00.000Z')).toBe(45);
  });

  it('the typical work of a project is the median of the items that were measured', () => {
    expect(typicalWork([0, 30, 90, 60])).toEqual({ minutes: 60, measuredItems: 3 });
    expect(typicalWork([0, 0])).toBeNull();
  });

  it('a suggestion of hours rounds the measured time up to the next quarter of an hour', () => {
    expect(hoursToSuggest(61)).toBe(1.25);
    expect(hoursToSuggest(0)).toBe(0);
  });
});
