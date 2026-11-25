import {
  type EffortLevel,
  effortLevelSchema,
  type EngineChoice,
  type EngineProfiles,
  type ModelOption,
} from '@crowd-control/protocol';
import { effortLevelsOf, FALLBACK_MODELS, PROFILE_NAMES } from '../../lib/engine.ts';

const LOWEST_FIRST: readonly EffortLevel[] = effortLevelSchema.options;

export interface EnginePick {
  model?: string;
  effort?: EffortLevel;
}

export function effortsLowestFirst(levels: readonly EffortLevel[]): EffortLevel[] {
  return LOWEST_FIRST.filter((level) => levels.includes(level));
}

export function nearestEffort(
  levels: readonly EffortLevel[],
  wanted: EffortLevel | null,
): EffortLevel | null {
  if (wanted === null || levels.includes(wanted)) return wanted;
  const target = LOWEST_FIRST.indexOf(wanted);
  const byDistance = effortsLowestFirst(levels).sort(
    (a, b) =>
      Math.abs(LOWEST_FIRST.indexOf(a) - target) - Math.abs(LOWEST_FIRST.indexOf(b) - target),
  );
  return byDistance[0] ?? null;
}

export function engineInEffect(base: EngineChoice, pick: EnginePick): EngineChoice {
  return { model: pick.model ?? base.model, effort: pick.effort ?? base.effort };
}

export function withPickedModel(
  models: ModelOption[],
  base: EngineChoice,
  pick: EnginePick,
  model: string,
): EnginePick {
  const { effort } = engineInEffect(base, pick);
  const fitting = nearestEffort(effortLevelsOf(models, model), effort);
  return fitting === null || fitting === effort
    ? { ...pick, model }
    : { ...pick, model, effort: fitting };
}

export function whatChanged(base: EngineChoice, pick: EnginePick): EnginePick {
  return {
    ...(pick.model === undefined || pick.model === base.model ? {} : { model: pick.model }),
    ...(pick.effort === undefined || pick.effort === base.effort ? {} : { effort: pick.effort }),
  };
}

export function withoutTheSent(pick: EnginePick, sent: EnginePick): EnginePick {
  return {
    ...(pick.model === undefined || pick.model === sent.model ? {} : { model: pick.model }),
    ...(pick.effort === undefined || pick.effort === sent.effort ? {} : { effort: pick.effort }),
  };
}

export function modelsToOffer(reported: ModelOption[], profiles: EngineProfiles): ModelOption[] {
  if (reported.length > 0) return reported;
  const ofProfiles = [...new Set(PROFILE_NAMES.map((name) => profiles[name].model))].filter(
    (model) => model !== null,
  );
  if (ofProfiles.length === 0) return FALLBACK_MODELS;
  return ofProfiles.map((model) => ({
    value: model,
    displayName: model,
    description: '',
    effortLevels: [...LOWEST_FIRST],
  }));
}

export function profileTagsByEffort(
  profiles: EngineProfiles,
): Partial<Record<EffortLevel, (typeof PROFILE_NAMES)[number]>> {
  const tags: Partial<Record<EffortLevel, (typeof PROFILE_NAMES)[number]>> = {};
  for (const name of [...PROFILE_NAMES].reverse()) {
    const { effort } = profiles[name];
    if (effort !== null) tags[effort] = name;
  }
  return tags;
}
