import type { ModelOption } from '@crowd-control/protocol';
import { usePanelStore } from '../panelContext.ts';
import { FALLBACK_MODELS } from './engine.ts';

export function useKnownModels(sessionId?: string): ModelOption[] {
  return usePanelStore((state) => {
    const own = sessionId === undefined ? undefined : state.sessionFeeds[sessionId];
    if (own && own.transcript.models.length > 0) return own.transcript.models;
    const reported = Object.values(state.sessionFeeds).find(
      (feed) => feed.transcript.models.length > 0,
    );
    return reported?.transcript.models ?? FALLBACK_MODELS;
  });
}
