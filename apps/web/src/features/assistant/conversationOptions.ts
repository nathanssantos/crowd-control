import type { AssistantModel, AssistantStatus } from '@crowd-control/protocol';
import { effortAccepted } from './useAssistantModels.ts';

export type AttachedConversation = AssistantStatus['projectConversation'];

export type OptionsTarget = 'settings' | 'conversation' | 'read_only';

export interface ServiceOptions {
  model: string;
  effort: string | null;
}

export interface OptionsChoice {
  target: OptionsTarget;
  model: string | null;
  currentModel: AssistantModel | undefined;
  effortShown: string | null;
  effortChoices: (string | null)[];
  effortAccepted: boolean;
  nextModel: AssistantModel | undefined;
  nextEffort: string | null;
}

export function optionsTargetOf(attached: AttachedConversation): OptionsTarget {
  if (attached === null) return 'settings';
  const control = attached.optionsControl;
  return control === 'typed' || control === 'restart' ? 'conversation' : 'read_only';
}

function nextOf<T>(choices: readonly T[], current: T): T | undefined {
  return choices[(choices.indexOf(current) + 1) % choices.length];
}

function serviceChoice(models: readonly AssistantModel[], service: ServiceOptions): OptionsChoice {
  const currentModel = models.find((model) => model.id === service.model);
  const effortShown = effortAccepted(currentModel, service.effort) ? service.effort : null;
  const effortChoices: (string | null)[] = [null, ...(currentModel?.effortLevels ?? [])];
  return {
    target: 'settings',
    model: service.model,
    currentModel,
    effortShown,
    effortChoices,
    effortAccepted: effortShown === service.effort,
    nextModel:
      models[(models.findIndex((model) => model.id === service.model) + 1) % models.length],
    nextEffort: nextOf(effortChoices, effortShown) ?? null,
  };
}

export function optionsChoiceOf(
  models: readonly AssistantModel[],
  { service, attached }: { service: ServiceOptions; attached: AttachedConversation },
): OptionsChoice {
  if (attached === null) return serviceChoice(models, service);
  const model = attached.model ?? null;
  const effort = attached.effort ?? null;
  const currentModel = models.find((each) => each.id === model);
  const effortChoices: (string | null)[] = [...(currentModel?.effortLevels ?? [])];
  return {
    target: optionsTargetOf(attached),
    model,
    currentModel,
    effortShown: effort,
    effortChoices,
    effortAccepted: true,
    nextModel: models[(models.findIndex((each) => each.id === model) + 1) % models.length],
    nextEffort: nextOf(effortChoices, effort) ?? null,
  };
}
