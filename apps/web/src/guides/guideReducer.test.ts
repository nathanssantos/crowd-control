import { describe, expect, it } from 'vitest';
import { currentStep, guideReducer, type GuideEvent, initialGuideState } from './guideReducer.ts';
import type { Guide, GuideFacts } from './types.ts';

const facts: GuideFacts = {
  'has-project': true,
  'no-project': false,
  'has-session': true,
  'no-session': false,
  'has-attention': false,
  'no-attention': true,
};

const guide: Guide = {
  id: 'ask',
  title: 'Ask',
  description: 'Ask an agent',
  steps: [
    {
      id: 'open',
      target: 'new-request',
      title: 'Open',
      body: '',
      advance: { signal: 'request-dialog-opened' },
    },
    {
      id: 'attach',
      target: 'request-attach',
      title: 'Attach',
      body: '',
      optional: true,
      advance: { signal: 'attachment-added' },
    },
    { id: 'pick', target: 'request-destination', title: 'Pick', body: '', advance: 'next' },
    { id: 'click', target: 'request-send', title: 'Click', body: '', advance: 'target-click' },
    { id: 'empty', target: null, title: 'Empty', body: '', when: 'no-session', advance: 'next' },
  ],
};

function after(events: GuideEvent[], completed: string[] = []) {
  return events.reduce(guideReducer, initialGuideState(completed));
}

const started: GuideEvent = { type: 'started', guide, facts };

function stepAfter(events: GuideEvent[]) {
  return currentStep(after(events))?.id ?? null;
}

describe('guide reducer', () => {
  it('starts at the first step and leaves out the steps whose condition does not hold', () => {
    const state = after([started]);
    expect(currentStep(state)?.id).toBe('open');
    expect(state.active?.steps.map((step) => step.id)).toEqual(['open', 'attach', 'pick', 'click']);
  });

  it('a guide with no step for the current situation does not start', () => {
    const onlyWithoutSession: Guide = { ...guide, steps: guide.steps.slice(4) };
    expect(after([{ type: 'started', guide: onlyWithoutSession, facts }]).active).toBeNull();
  });

  it('advances when the person does what the step waits for', () => {
    expect(stepAfter([started, { type: 'signal', signal: 'request-dialog-opened' }])).toBe(
      'attach',
    );
  });

  it('does not advance on another signal', () => {
    expect(stepAfter([started, { type: 'signal', signal: 'request-sent' }])).toBe('open');
  });

  it('a step that waits for an action ignores the next button', () => {
    expect(stepAfter([started, { type: 'next' }])).toBe('open');
  });

  it('an optional step can be skipped and a required one cannot', () => {
    const atOptional: GuideEvent[] = [started, { type: 'signal', signal: 'request-dialog-opened' }];
    expect(stepAfter([started, { type: 'skipped' }])).toBe('open');
    expect(stepAfter([...atOptional, { type: 'skipped' }])).toBe('pick');
  });

  it('a step of reading advances with the next button', () => {
    const atReading: GuideEvent[] = [
      started,
      { type: 'signal', signal: 'request-dialog-opened' },
      { type: 'skipped' },
    ];
    expect(stepAfter([...atReading, { type: 'signal', signal: 'request-sent' }])).toBe('pick');
    expect(stepAfter([...atReading, { type: 'next' }])).toBe('click');
  });

  it('a step that waits for a click on the target advances on it and on nothing else', () => {
    const atClick: GuideEvent[] = [
      started,
      { type: 'signal', signal: 'request-dialog-opened' },
      { type: 'skipped' },
      { type: 'next' },
    ];
    expect(stepAfter([...atClick, { type: 'next' }])).toBe('click');
    expect(after([...atClick, { type: 'target-clicked' }]).active).toBeNull();
    expect(stepAfter([started, { type: 'target-clicked' }])).toBe('open');
  });

  it('back returns one step and stops at the first', () => {
    const atSecond: GuideEvent[] = [started, { type: 'signal', signal: 'request-dialog-opened' }];
    expect(stepAfter([...atSecond, { type: 'back' }])).toBe('open');
    expect(stepAfter([started, { type: 'back' }])).toBe('open');
  });

  it('a target that never shows up is marked, and then the next button moves on', () => {
    const missing = after([started, { type: 'target-missing' }]);
    expect(missing.active?.targetMissing).toBe(true);
    expect(currentStep(guideReducer(missing, { type: 'next' }))?.id).toBe('attach');
  });

  it('a target that shows up late clears the mark, and a new step starts without it', () => {
    expect(
      after([started, { type: 'target-missing' }, { type: 'target-found' }]).active,
    ).toMatchObject({ targetMissing: false });
    expect(
      after([started, { type: 'target-missing' }, { type: 'next' }]).active?.targetMissing,
    ).toBe(false);
  });

  it('finishing the last step ends the guide and records it as completed, once', () => {
    const finish: GuideEvent[] = [
      started,
      { type: 'signal', signal: 'request-dialog-opened' },
      { type: 'skipped' },
      { type: 'next' },
      { type: 'target-clicked' },
    ];
    expect(after(finish)).toEqual({ active: null, completed: ['ask'] });
    expect(after(finish, ['ask', 'other']).completed).toEqual(['ask', 'other']);
  });

  it('leaving the guide ends it without recording it', () => {
    expect(after([started, { type: 'exited' }])).toEqual({ active: null, completed: [] });
  });

  it('with no guide running every event but a start is ignored', () => {
    const idle = initialGuideState(['done']);
    expect(guideReducer(idle, { type: 'next' })).toBe(idle);
    expect(guideReducer(idle, { type: 'signal', signal: 'request-sent' })).toBe(idle);
  });
});
