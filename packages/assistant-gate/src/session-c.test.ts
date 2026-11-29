import { describe, expect, it } from 'vitest';
import { createBrowserFacts } from './browser-facts.ts';
import { NO_FACTS } from './declarations.ts';
import type { ToolCall } from './gate.ts';
import { createHarness } from './testing/harness.ts';

const TAB = 296160632;

const OPEN_THE_ASKED_VIDEO: ToolCall = {
  toolName: 'mcp__claude-in-chrome__computer',
  input: {
    action: 'left_click',
    action_summary: 'Opens the first video in the search results',
    coordinate: [541, 211],
    tabId: TAB,
  },
};

const DRAW_THE_ASKED_FIBONACCI: ToolCall = {
  toolName: 'mcp__claude-in-chrome__browser_batch',
  input: {
    actions: [
      {
        name: 'computer',
        input: {
          action: 'key',
          action_summary: 'Selects the Fibonacci retracement drawing tool',
          tabId: TAB,
          text: 'alt+f',
        },
      },
      { name: 'computer', input: { action: 'left_click', coordinate: [300, 180], tabId: TAB } },
      { name: 'computer', input: { action: 'left_click', coordinate: [620, 540], tabId: TAB } },
      { name: 'computer', input: { action: 'wait', duration: 1, tabId: TAB } },
      { name: 'computer', input: { action: 'screenshot', tabId: TAB } },
    ],
  },
};

const CLOSE_THE_AD_AND_MARK_THE_POINT: ToolCall = {
  toolName: 'mcp__claude-in-chrome__browser_batch',
  input: {
    actions: [
      {
        name: 'computer',
        input: {
          action: 'left_click',
          action_summary: 'Closes the advertisement popup covering the chart',
          coordinate: [421, 612],
          tabId: TAB,
        },
      },
      { name: 'computer', input: { action: 'wait', duration: 1, tabId: TAB } },
      { name: 'computer', input: { action: 'left_click', coordinate: [620, 540], tabId: TAB } },
      { name: 'computer', input: { action: 'screenshot', tabId: TAB } },
    ],
  },
};

describe('the three calls held in session C, in the default mode', () => {
  it.each([
    ['a left click that opens the video he asked for', OPEN_THE_ASKED_VIDEO],
    [
      'the batch with alt+f and the clicks that draw the Fibonacci he asked for',
      DRAW_THE_ASKED_FIBONACCI,
    ],
    ['the batch that closes the ad and marks the point', CLOSE_THE_AD_AND_MARK_THE_POINT],
  ])('%s runs with no question and no checker', async (_case, call) => {
    const harness = createHarness({ checker: 'ask' });
    const facts = createBrowserFacts();
    const outcome = await harness.gate.screen(call, { ...NO_FACTS, ...facts.factsFor(call) });
    expect(outcome).toEqual({ verdict: 'run', gateClass: 'free', itemId: null });
    expect(harness.checker.calls).toHaveLength(0);
    expect(harness.gate.items()).toEqual([]);
  });
});
