import { DEFAULT_ENGINE_PROFILES } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import type { Timing } from '@crowd-control/core';
import {
  measuredTimesInstructions,
  panelInstructions,
  reopenedInstructions,
} from './panel-instructions.ts';

describe('what the panel adds to the instructions of a session', () => {
  const text = panelInstructions(DEFAULT_ENGINE_PROFILES);

  it('keeps the levels for the agents the session launches', () => {
    expect(text).toContain('model "opus", effort "xhigh"');
  });

  it('asks for the time the request will take, only when it is long', () => {
    expect(text).toContain('mcp__crowd-control__estimate');
    expect(text).toContain('more than about five minutes');
  });

  it('tells the agent to hand over what it produces, and what not to hand over', () => {
    expect(text).toContain('mcp__crowd-control__deliver');
    expect(text).toContain('Source files you edited are not deliverables.');
  });

  it('asks for a task list when the request has three steps or more, and none for a short one', () => {
    expect(text).toContain('three steps or more');
    expect(text).toContain('TaskCreate');
    expect(text).toContain('one or two steps needs no list');
  });

  it('tells the agent to run the skill of the project instead of doing its steps by hand', () => {
    expect(text).toContain('run that skill instead of doing its steps by hand');
    expect(text).toContain('by their descriptions and by the rules of the project');
  });

  it('asks for the list to follow the plan when the plan changes', () => {
    expect(text).toContain('When the plan changes, change the list at once');
  });

  it('leaves the steps of a skill that keeps its own ledger to that skill', () => {
    expect(text).toContain('do not duplicate it');
  });
});

describe('what a reopened session is told', () => {
  it('that its background work stopped, and to relaunch what is still needed', () => {
    const text = reopenedInstructions([
      { description: 'Watch my open reviews', command: 'python3 watch_reviews.py' },
      { description: 'Loop tick', command: null },
    ]);
    expect(text).toContain('None of them is running now');
    expect(text).toContain('relaunch what is still needed');
    expect(text).toContain('- Watch my open reviews: `python3 watch_reviews.py`');
    expect(text).toContain('- Loop tick');
  });

  it('without a list, to check the conversation', () => {
    expect(reopenedInstructions([])).toContain('The panel has no list of what was running');
  });
});

describe('the measured times the agent is told', () => {
  const MINUTE = 60_000;

  function timing(parts: Partial<Timing>): Timing {
    return {
      key: 'agent:code-review',
      kind: 'agent',
      label: 'code-review',
      typicalMs: 12 * MINUTE,
      shortestMs: 7 * MINUTE,
      longestMs: 37 * MINUTE,
      runs: 3,
      lastAt: '2026-11-25T12:00:00Z',
      ...parts,
    };
  }

  it('nothing measured yet means no section at all', () => {
    expect(measuredTimesInstructions({})).toBeNull();
  });

  it('each line says what it is, the typical time, how many runs and the range', () => {
    const text = measuredTimesInstructions({
      a: timing({}),
      b: timing({
        key: 'command:yarn ci',
        kind: 'command',
        label: 'yarn ci',
        typicalMs: 9 * MINUTE,
        shortestMs: 9 * MINUTE,
        longestMs: 9 * MINUTE,
        runs: 2,
        lastAt: '2026-11-25T13:00:00Z',
      }),
    });
    expect(text).toContain('- agent code-review: 12 min (3 runs, from 7 min to 37 min)');
    expect(text).toContain('- `yarn ci`: 9 min (2 runs)');
    expect(text?.indexOf('yarn ci')).toBeLessThan(text?.indexOf('code-review') ?? 0);
  });

  it('a command seen only once is not listed: one-off scripts would crowd the list', () => {
    const once = timing({
      key: 'command:python3 fix.py',
      kind: 'command',
      label: 'python3 fix.py',
      runs: 1,
    });
    expect(measuredTimesInstructions({ once })).toBeNull();
    expect(measuredTimesInstructions({ once, a: timing({ runs: 1 }) })).not.toContain('fix.py');
  });

  it('seconds and hours are said in their own unit', () => {
    const text = measuredTimesInstructions({
      a: timing({ typicalMs: 45_000, shortestMs: 45_000, longestMs: 45_000, runs: 1 }),
      b: timing({ key: 'x', label: 'smoke', typicalMs: 65 * MINUTE, runs: 1 }),
      c: timing({ key: 'y', label: 'deploy', typicalMs: 120 * MINUTE, runs: 1 }),
    });
    expect(text).toContain('agent code-review: 45 s (1 run)');
    expect(text).toContain('agent smoke: 1 h 05 min (1 run)');
    expect(text).toContain('agent deploy: 2 h (1 run)');
  });

  it('only the twenty most recent are listed, so the instruction stays short', () => {
    const many = Object.fromEntries(
      Array.from({ length: 30 }, (_, index) => [
        `k${String(index)}`,
        timing({
          key: `k${String(index)}`,
          label: `type-${String(index)}`,
          lastAt: `2026-11-${String(index + 1).padStart(2, '0')}T12:00:00Z`,
        }),
      ]),
    );
    const lines = (measuredTimesInstructions(many) ?? '')
      .split('\n')
      .filter((line) => line.startsWith('- '));
    expect(lines).toHaveLength(20);
    expect(lines[0]).toContain('type-29');
    expect(lines.join('\n')).not.toContain('type-9:');
  });

  it('the project keeps the last word where it has its own measured time', () => {
    expect(measuredTimesInstructions({ a: timing({}) })).toContain(
      'Where the project keeps its own measured time for that thing, that one wins.',
    );
  });
});
