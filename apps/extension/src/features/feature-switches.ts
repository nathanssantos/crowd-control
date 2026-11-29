import type { WorkspaceState } from '@crowd-control/core';
import { FEATURES, type Feature, featureIsOn } from '@crowd-control/protocol';

export const FEATURE_NAMES: Readonly<Record<Feature, string>> = {
  needsYou: 'Precisa de você',
  sessions: 'Sessões',
  loops: 'Loops',
  assistant: 'Assistente',
};

export const FEATURE_VIEWS: Readonly<Record<Feature, string>> = {
  needsYou: 'crowdControl.needsYou',
  sessions: 'crowdControl.sessions',
  loops: 'crowdControl.loops',
  assistant: 'crowdControl.assistant',
};

export interface FeatureCommand {
  id: string;
  feature: Feature;
  on: boolean;
  title: string;
}

type SettingsOf = Pick<WorkspaceState, 'settings'> | null;

export function featureOn(workspace: SettingsOf, feature: Feature): boolean {
  return workspace === null || featureIsOn(workspace.settings, feature);
}

export function featureOffContext(feature: Feature): string {
  return `crowdControl.${feature}Off`;
}

export function featureContexts(workspace: SettingsOf): [string, boolean][] {
  return FEATURES.map((feature) => [featureOffContext(feature), !featureOn(workspace, feature)]);
}

function commandIdOf(feature: Feature, on: boolean): string {
  const name = `${feature.charAt(0).toUpperCase()}${feature.slice(1)}`;
  return `crowdControl.turn${name}${on ? 'On' : 'Off'}`;
}

export const FEATURE_COMMANDS: readonly FeatureCommand[] = FEATURES.flatMap((feature) =>
  [false, true].map((on) => ({
    id: commandIdOf(feature, on),
    feature,
    on,
    title: `${on ? 'Ligar' : 'Desligar'} ${FEATURE_NAMES[feature]}`,
  })),
);

export function featureNotice(feature: Feature, on: boolean): string {
  return `${FEATURE_NAMES[feature]}: ${on ? 'ligado' : 'desligado'}.`;
}

export interface Disposer {
  dispose: () => void;
}

export interface PieceSwitch extends Disposer {
  turn: (on: boolean) => void;
}

export function pieceSwitch(start: () => Disposer): PieceSwitch {
  let running: Disposer | null = null;
  return {
    turn: (on) => {
      if (on && running === null) running = start();
      if (!on && running !== null) {
        running.dispose();
        running = null;
      }
    },
    dispose: () => {
      running?.dispose();
      running = null;
    },
  };
}
