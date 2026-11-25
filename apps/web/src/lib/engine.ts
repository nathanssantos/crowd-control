import {
  type EffortLevel,
  effortLevelSchema,
  type EngineChoice,
  type EngineProfileName,
  engineProfileNameSchema,
  type EngineProfiles,
  type ModelOption,
  type SessionProfile,
} from '@crowd-control/protocol';
import { messages } from '../messages.ts';

const MODEL_ALIASES = ['opus', 'sonnet', 'haiku', 'fable'] as const;

const ALL_EFFORT_LEVELS: EffortLevel[] = [...effortLevelSchema.options];
export const PROFILE_NAMES: EngineProfileName[] = [...engineProfileNameSchema.options];

export const FALLBACK_MODELS: ModelOption[] = MODEL_ALIASES.map((alias) => ({
  value: alias,
  displayName: alias,
  description: '',
  effortLevels: ALL_EFFORT_LEVELS,
}));

export function engineSummary(choice: EngineChoice): string {
  const { defaultShort } = messages.engine;
  return `${choice.model ?? defaultShort} · ${choice.effort ?? defaultShort}`;
}

export function effortLevelsOf(models: ModelOption[], model: string | null): EffortLevel[] {
  const known = model === null ? undefined : models.find((option) => option.value === model);
  return known ? known.effortLevels : ALL_EFFORT_LEVELS;
}

export function withModel(
  models: ModelOption[],
  choice: EngineChoice,
  model: string | null,
): EngineChoice {
  const levels = effortLevelsOf(models, model);
  const keepsEffort = choice.effort !== null && levels.includes(choice.effort);
  return { model, effort: keepsEffort ? choice.effort : null };
}

function runsOn(profile: EngineChoice, engine: { model: string | null; effort: string | null }) {
  if (engine.effort === null || profile.effort !== engine.effort) return false;
  if (profile.model === null || engine.model === null) return true;
  return engine.model === profile.model || engine.model.includes(profile.model);
}

export function profileMatching(
  profiles: EngineProfiles,
  engine: { model: string | null; effort: string | null },
): EngineProfileName | null {
  return PROFILE_NAMES.find((name) => runsOn(profiles[name], engine)) ?? null;
}

export interface SessionEngineView {
  profile: SessionProfile | null;
  model: string | null;
  effort: string | null;
  chosenModel: string | null;
  chosenEffort: EffortLevel | null;
}

export function sessionEngineLabel(session: SessionEngineView): string {
  if (session.profile !== null && session.profile !== 'custom') {
    return messages.engine.profiles[session.profile];
  }
  return engineSummary({
    model: session.chosenModel ?? session.model,
    effort: session.chosenEffort,
  });
}
