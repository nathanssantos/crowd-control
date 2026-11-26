import type { CoachmarkSide } from '@crowd-control/ui';

export type GuideSignal =
  | 'project-dialog-opened'
  | 'project-added'
  | 'request-dialog-opened'
  | 'request-text-entered'
  | 'attachment-added'
  | 'request-sent'
  | 'attention-resolved'
  | 'permission-mode-changed'
  | 'theme-changed'
  | 'history-dialog-opened'
  | 'conversation-selected'
  | 'conversation-adopted'
  | 'settings-opened'
  | 'default-mode-changed'
  | 'session-flow-opened'
  | 'loops-opened'
  | 'loop-opened'
  | 'work-opened'
  | 'setup-opened'
  | 'accounts-opened'
  | 'tab-changed:steps'
  | 'tab-changed:agents'
  | 'tab-changed:deliverables'
  | 'tab-changed:details';

export type GuideCondition =
  'has-project' | 'no-project' | 'has-session' | 'no-session' | 'has-attention' | 'no-attention';
export type GuideRoute = 'home' | 'session';
export type GuidePreparation =
  | 'open-sidebar'
  | 'close-sidebar'
  | 'open-session-panel'
  | 'open-session-options'
  | 'close-settings';
export type GuideAdvance = 'next' | 'target-click' | { signal: GuideSignal };
export type GuideFacts = Record<GuideCondition, boolean>;

export interface GuideStep {
  id: string;
  target: string | null;
  route?: GuideRoute;
  prepare?: GuidePreparation;
  title: string;
  body: string;
  placement?: CoachmarkSide;
  optional?: boolean;
  when?: GuideCondition;
  offerGuide?: string;
  advance: GuideAdvance;
}

export interface Guide {
  id: string;
  title: string;
  description: string;
  steps: GuideStep[];
}
