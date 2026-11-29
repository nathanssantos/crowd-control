import { type AssistantModel, FALLBACK_ASSISTANT_MODELS } from '@crowd-control/protocol';
import { useQuery } from '@tanstack/react-query';
import { useApiClient } from '../../panelContext.ts';

const MODELS_QUERY_KEY = ['assistant', 'models'];

export function useAssistantModels(): readonly AssistantModel[] {
  const client = useApiClient();
  const models = useQuery({
    queryKey: MODELS_QUERY_KEY,
    queryFn: () => client.assistantModels(),
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
  });
  return models.data !== undefined && models.data.length > 0
    ? models.data
    : FALLBACK_ASSISTANT_MODELS;
}

export function effortAccepted(model: AssistantModel | undefined, effort: string | null): boolean {
  return effort === null || (model?.effortLevels.includes(effort) ?? false);
}
