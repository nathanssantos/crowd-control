import type { ModelOption } from '@crowd-control/protocol';

export function modelTakesEffort(models: ModelOption[], model: string | null): boolean | null {
  if (model === null) return null;
  const known = models.find((option) => option.value === model || model.includes(option.value));
  return known ? known.effortLevels.length > 0 : null;
}
