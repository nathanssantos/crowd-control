import type { Guide, GuideFacts, GuideSignal, GuideStep } from './types.ts';

export interface ActiveGuide {
  guide: Guide;
  steps: GuideStep[];
  index: number;
  targetMissing: boolean;
}

export interface GuideState {
  active: ActiveGuide | null;
  completed: string[];
}

export type GuideEvent =
  | { type: 'started'; guide: Guide; facts: GuideFacts }
  | { type: 'next' }
  | { type: 'back' }
  | { type: 'skipped' }
  | { type: 'exited' }
  | { type: 'signal'; signal: GuideSignal }
  | { type: 'target-clicked' }
  | { type: 'target-missing' }
  | { type: 'target-found' };

export function initialGuideState(completed: string[]): GuideState {
  return { active: null, completed };
}

export function currentStep(state: GuideState): GuideStep | null {
  return state.active?.steps[state.active.index] ?? null;
}

function advanced(state: GuideState, active: ActiveGuide): GuideState {
  if (active.index + 1 < active.steps.length) {
    return { ...state, active: { ...active, index: active.index + 1, targetMissing: false } };
  }
  const completed = state.completed.includes(active.guide.id)
    ? state.completed
    : [...state.completed, active.guide.id];
  return { active: null, completed };
}

export function guideReducer(state: GuideState, event: GuideEvent): GuideState {
  if (event.type === 'started') {
    const steps = event.guide.steps.filter(
      (step) => step.when === undefined || event.facts[step.when],
    );
    if (steps.length === 0) return state;
    return { ...state, active: { guide: event.guide, steps, index: 0, targetMissing: false } };
  }
  const { active } = state;
  const step = currentStep(state);
  if (!active || !step) return state;
  switch (event.type) {
    case 'exited':
      return { ...state, active: null };
    case 'back':
      return active.index === 0
        ? state
        : { ...state, active: { ...active, index: active.index - 1, targetMissing: false } };
    case 'next':
      return step.advance === 'next' || active.targetMissing ? advanced(state, active) : state;
    case 'skipped':
      return step.optional === true ? advanced(state, active) : state;
    case 'target-clicked':
      return step.advance === 'target-click' ? advanced(state, active) : state;
    case 'signal':
      return typeof step.advance === 'object' && step.advance.signal === event.signal
        ? advanced(state, active)
        : state;
    case 'target-missing':
      return active.targetMissing
        ? state
        : { ...state, active: { ...active, targetMissing: true } };
    case 'target-found':
      return active.targetMissing
        ? { ...state, active: { ...active, targetMissing: false } }
        : state;
  }
}
