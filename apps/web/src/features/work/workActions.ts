import { requestOfAction } from '@crowd-control/core';
import type { WorkAction, WorkActionIcon, WorkActionsResponse } from '@crowd-control/protocol';
import {
  BranchIcon,
  DeliverableIcon,
  EditIcon,
  type IconProps,
  LoopIcon,
  NewRequestIcon,
  ReviewIcon,
  SearchIcon,
  SendIcon,
  SkillIcon,
  TimeIcon,
  ToolIcon,
} from '@crowd-control/ui';
import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useMemo } from 'react';
import { retryOnlyWhenTheServiceDidNotAnswer } from '../../lib/apiFailure.ts';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { useShellActions } from '../shell/shellActions.ts';

export interface ActionSubject {
  key: string;
  title: string;
  url: string | null;
}

export interface CardAction {
  label: string;
  icon: WorkActionIcon;
  start: (subject: ActionSubject) => void;
}

export const ACTION_ICONS: Record<WorkActionIcon, (props: IconProps) => ReactNode> = {
  ask: NewRequestIcon,
  build: ToolIcon,
  review: ReviewIcon,
  deliver: SendIcon,
  loop: LoopIcon,
  survey: SearchIcon,
  write: EditIcon,
  time: TimeIcon,
  document: DeliverableIcon,
  branch: BranchIcon,
  skill: SkillIcon,
};

export function workActionsQueryKey(projectId: string): string[] {
  return ['work-actions', projectId];
}

export interface CardActions {
  actions: CardAction[];
  problems: WorkActionsResponse['problems'];
}

export function useCardActions(projectId: string): CardActions {
  const client = useApiClient();
  const { openRequestDialog } = useShellActions();
  const declared = useQuery({
    queryKey: workActionsQueryKey(projectId),
    queryFn: () => client.workActions(projectId),
    retry: retryOnlyWhenTheServiceDidNotAnswer,
  });
  const { data } = declared;

  return useMemo(() => {
    const ask: CardAction = {
      label: messages.work.askAction,
      icon: 'ask',
      start: ({ key, title, url }) => {
        openRequestDialog({ projectId, text: messages.work.requestText(key, title, url) });
      },
    };
    const declaredAction = (action: WorkAction): CardAction => ({
      label: action.label,
      icon: action.icon,
      start: (subject) => {
        openRequestDialog({
          projectId,
          text: requestOfAction(action.request, subject),
          inNewSession: action.to === 'new_session',
        });
      },
    });
    const actions = (data?.actions ?? []).map(declaredAction);
    return { actions: actions.length === 0 ? [ask] : actions, problems: data?.problems ?? [] };
  }, [data, openRequestDialog, projectId]);
}
