import type {
  EffortLevel,
  EngineChoice,
  EngineProfiles,
  ModelOption,
} from '@crowd-control/protocol';
import { useState } from 'react';
import { usePanelStore } from '../../panelContext.ts';
import {
  engineInEffect,
  type EnginePick,
  modelsToOffer,
  whatChanged,
  withoutTheSent,
  withPickedModel,
} from './engineChoice.ts';

const NO_MODELS: ModelOption[] = [];

export interface EngineChoiceState {
  models: ModelOption[];
  profiles: EngineProfiles;
  engine: EngineChoice;
  changed: EnginePick;
  pickModel: (model: string) => void;
  pickEffort: (effort: EffortLevel) => void;
  forget: (sent: EnginePick) => void;
}

export interface SessionEngineSource {
  sessionId?: string;
  chosenModel: string | null;
  chosenEffort: EffortLevel | null;
}

export function useEngineChoice(session: SessionEngineSource | null): EngineChoiceState {
  const profiles = usePanelStore((state) => state.workspace.settings.profiles);
  const defaultProfile = usePanelStore((state) => state.workspace.settings.defaultProfile);
  const sessionId = session?.sessionId;
  const reported = usePanelStore((state) =>
    sessionId === undefined
      ? NO_MODELS
      : (state.sessionFeeds[sessionId]?.transcript.models ?? NO_MODELS),
  );
  const [pick, setPick] = useState<EnginePick>({});
  const models = modelsToOffer(reported, profiles);
  const base: EngineChoice = {
    model: session?.chosenModel ?? profiles[defaultProfile].model,
    effort: session?.chosenEffort ?? profiles[defaultProfile].effort,
  };
  return {
    models,
    profiles,
    engine: engineInEffect(base, pick),
    changed: whatChanged(base, pick),
    pickModel: (model) => {
      setPick((current) => withPickedModel(models, base, current, model));
    },
    pickEffort: (effort) => {
      setPick((current) => ({ ...current, effort }));
    },
    forget: (sent) => {
      setPick((current) => withoutTheSent(current, sent));
    },
  };
}
