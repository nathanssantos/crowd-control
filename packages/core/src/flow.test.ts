import type { LoopLedger } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { FIXTURE_TIME } from './fixtures.ts';
import {
  flowLanes,
  flowSummary,
  loopFlow,
  loopsInOrder,
  loopStatus,
  loopWaitsForPerson,
  loopName,
  openLoopQuestions,
} from './flow.ts';

const LEDGER: LoopLedger = {
  schemaVersion: 1,
  scope: 'epic-9',
  title: 'epic-9 — Supplier form',
  status: 'RUNNING',
  mode: 'balanced',
  limits: { devTotal: 5, devPerLane: 1, reviewers: 5 },
  startedAt: FIXTURE_TIME,
  endedAt: null,
  lastTick: FIXTURE_TIME,
  reportUrl: null,
  items: [
    { number: '1', title: 'Survey', state: 'done', lane: 'docs', deps: [], badDeps: [] },
    { number: '2', title: 'API', state: 'in progress', lane: 'back', deps: ['1'], badDeps: [] },
    { number: '3', title: 'Screen', state: 'open', lane: 'front', deps: ['1'], badDeps: [] },
    { number: '4', title: 'Docs', state: 'open', lane: 'docs', deps: ['2', '3'], badDeps: [] },
    {
      number: '5',
      title: 'Fixes',
      state: 'blocked: waits for design',
      lane: 'front',
      deps: ['3'],
      badDeps: [],
    },
    { number: '6', title: 'Old idea', state: 'dropped', lane: '', deps: [], badDeps: [] },
    { number: '7', title: 'Orphan', state: 'open', lane: 'front', deps: ['99'], badDeps: [] },
  ],
  ready: ['3'],
  stuck: { '7': ['depende do item 99, que não existe'] },
  unreadableLines: 0,
  questions: [
    { text: 'Which centre?', blocking: true, askedAt: FIXTURE_TIME, answeredAt: null },
    { text: 'Old one', blocking: false, askedAt: FIXTURE_TIME, answeredAt: FIXTURE_TIME },
  ],
};

describe('the flow of a loop', () => {
  const flow = loopFlow(LEDGER);

  it('each item keeps the state the loop recorded, and what can start now comes from the loop', () => {
    expect(
      flow.nodes.map((node) => [node.refs.itemNumber, node.state, node.lane, node.detail]),
    ).toEqual([
      ['1', 'done', 'docs', null],
      ['2', 'running', 'back', null],
      ['3', 'ready', 'front', null],
      ['4', 'pending', 'docs', null],
      ['5', 'blocked', 'front', 'waits for design'],
      ['6', 'skipped', null, null],
      ['7', 'blocked', 'front', 'depende do item 99, que não existe'],
    ]);
    expect(flow.nodes.every((node) => node.certainty === 'confirmed')).toBe(true);
  });

  it('a dependency becomes an arrow, and one that points to a missing item draws none', () => {
    expect(flow.edges).toEqual([
      { from: 'item:1', to: 'item:2', kind: 'needs' },
      { from: 'item:1', to: 'item:3', kind: 'needs' },
      { from: 'item:2', to: 'item:4', kind: 'needs' },
      { from: 'item:3', to: 'item:4', kind: 'needs' },
      { from: 'item:3', to: 'item:5', kind: 'needs' },
    ]);
  });

  it('the summary counts each state once', () => {
    expect(flowSummary(flow)).toMatchObject({
      total: 7,
      done: 1,
      running: 1,
      ready: 1,
      pending: 1,
      blocked: 2,
      skipped: 1,
    });
  });

  it('the lanes come in the order the loop lists them', () => {
    expect(flowLanes(flow)).toEqual(['docs', 'back', 'front', null]);
  });

  it('the questions still open are the ones without an answer', () => {
    expect(openLoopQuestions(LEDGER).map((question) => question.text)).toEqual(['Which centre?']);
  });
});

describe('the state of a loop as the person should read it', () => {
  const NOW = new Date('2026-11-25T12:00:00.000Z');
  const A_MINUTE_AGO = '2026-11-25T11:59:00.000Z';
  const TEN_MINUTES_AGO = '2026-11-25T11:50:00.000Z';
  const A_MONTH_AGO = '2026-10-27T12:00:00.000Z';
  const NINE_DAYS_AGO = '2026-11-16T12:00:00.000Z';

  function state(
    status: string | null,
    lastTick: string | null,
    updatedAt = lastTick ?? A_MINUTE_AGO,
  ) {
    return loopStatus({ status, lastTick, updatedAt, liveTickSeconds: 360 }, NOW);
  }

  it('a loop marked as running is running only while its heartbeat is recent', () => {
    expect(state('RUNNING', A_MINUTE_AGO).kind).toBe('running');
    expect(state('RUNNING', TEN_MINUTES_AGO)).toMatchObject({
      kind: 'stalled',
      since: TEN_MINUTES_AGO,
    });
    expect(state('RUNNING', A_MONTH_AGO)).toMatchObject({ kind: 'stalled', since: A_MONTH_AGO });
  });

  it('a running loop with no heartbeat at all is stalled', () => {
    expect(loopStatus({ status: 'RUNNING', lastTick: null }, NOW).kind).toBe('stalled');
  });

  it('the limit of the heartbeat is the one the skill declares', () => {
    const loop = { status: 'RUNNING', lastTick: TEN_MINUTES_AGO, updatedAt: TEN_MINUTES_AGO };
    expect(loopStatus({ ...loop, liveTickSeconds: 3600 }, NOW).kind).toBe('running');
    expect(loopStatus(loop, NOW).kind).toBe('stalled');
  });

  it('a paused loop waits for the person while it is recent, and is just paused when it is old', () => {
    expect(state('PAUSED', NINE_DAYS_AGO)).toMatchObject({ kind: 'waiting', since: NINE_DAYS_AGO });
    expect(state('PAUSED', A_MONTH_AGO)).toMatchObject({ kind: 'paused', since: A_MONTH_AGO });
    expect(loopWaitsForPerson({ status: 'PAUSED', lastTick: NINE_DAYS_AGO }, NOW)).toBe(true);
    expect(loopWaitsForPerson({ status: 'PAUSED', lastTick: A_MONTH_AGO }, NOW)).toBe(false);
    expect(loopWaitsForPerson({ status: 'RUNNING', lastTick: A_MINUTE_AGO }, NOW)).toBe(false);
  });

  it('a loop closed with a note after the word is still done', () => {
    expect(state('DONE', A_MONTH_AGO).kind).toBe('done');
    expect(state('DONE (PR #134 em rascunho; cards andam depois)', A_MONTH_AGO).kind).toBe('done');
  });

  it('a planned loop reads the same in either language and in any case', () => {
    expect(state('PLANEJADO', null).kind).toBe('planned');
    expect(state('planned', null).kind).toBe('planned');
  });

  it('a loop without the field has no state, and an unknown word is shown in sentence case', () => {
    expect(state(null, null)).toEqual({ kind: 'none', since: null, text: null });
    expect(state('  ', null).kind).toBe('none');
    expect(state('AGUARDANDO DEPLOY', null)).toEqual({
      kind: 'other',
      since: null,
      text: 'Aguardando deploy',
    });
  });

  it('the list puts first what waits for the person, then what runs, and what is done last', () => {
    const loop = (
      scope: string,
      status: string | null,
      lastTick: string | null,
      updatedAt: string,
    ) => ({
      scope,
      status,
      lastTick,
      updatedAt,
      liveTickSeconds: 360,
    });
    const ordered = loopsInOrder(
      [
        loop('done', 'DONE', A_MONTH_AGO, A_MINUTE_AGO),
        loop('old-pause', 'PAUSED', A_MONTH_AGO, A_MONTH_AGO),
        loop('stalled', 'RUNNING', A_MONTH_AGO, A_MONTH_AGO),
        loop('planned', 'PLANEJADO', null, A_MONTH_AGO),
        loop('running', 'RUNNING', A_MINUTE_AGO, A_MINUTE_AGO),
        loop('waiting', 'PAUSED', NINE_DAYS_AGO, NINE_DAYS_AGO),
        loop('nothing', null, null, A_MONTH_AGO),
      ],
      NOW,
    );
    expect(ordered.map((entry) => entry.scope)).toEqual([
      'waiting',
      'running',
      'stalled',
      'planned',
      'old-pause',
      'nothing',
      'done',
    ]);
  });
});

describe('the questions of a loop that wait for the person', () => {
  const note = {
    text: 'Closed by the user; a build waits',
    pauseNote: true,
    blocking: true,
    askedAt: FIXTURE_TIME,
    answeredAt: null,
  };
  const asked = {
    text: 'Which cloud?',
    blocking: true,
    askedAt: FIXTURE_TIME,
    answeredAt: null,
  };

  it('the note the skill writes when it pauses gives way to a question that was really asked', () => {
    expect(openLoopQuestions({ questions: [note, asked] })).toEqual([asked]);
  });

  it('with no other question, the note is what the person sees', () => {
    expect(openLoopQuestions({ questions: [note] })).toEqual([note]);
  });

  it('an answered question does not wait', () => {
    expect(openLoopQuestions({ questions: [{ ...asked, answeredAt: FIXTURE_TIME }] })).toEqual([]);
  });

  it('the name of a loop does not repeat its key', () => {
    expect(loopName({ scope: 'epic-9', title: 'epic-9 — Supplier form' })).toBe('Supplier form');
    expect(loopName({ scope: 'epic-9', title: 'epic-9: Supplier form' })).toBe('Supplier form');
    expect(loopName({ scope: 'epic-9', title: 'Supplier form' })).toBe('Supplier form');
  });
});
