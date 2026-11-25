import type { WorkAction } from '@crowd-control/protocol';
import { Button, Dialog, Menu, MenuItem, NewRequestIcon } from '@crowd-control/ui';
import { createElement, useState } from 'react';
import { useBreakpoint } from '../../lib/useBreakpoint.ts';
import { messages } from '../../messages.ts';
import { ACTION_ICONS } from '../work/workActions.ts';
import { GuidedActionForm } from './GuidedActionForm.tsx';
import { useCommonRequests } from './useCommonRequests.ts';

export interface GuidedSessionRequestsProps {
  projectId: string;
  sessionId: string;
}

export function GuidedSessionRequests({ projectId, sessionId }: GuidedSessionRequestsProps) {
  const actions = useCommonRequests(projectId);
  const [chosen, setChosen] = useState<WorkAction | null>(null);
  const roomy = useBreakpoint('sm');
  if (actions.length === 0) return null;
  const close = () => {
    setChosen(null);
  };
  return (
    <>
      {roomy ? (
        <nav
          aria-label={messages.guided.commonRequests}
          className="flex flex-wrap items-center gap-2"
        >
          <span className="text-xs font-medium text-ink-muted">
            {messages.guided.commonRequests}
          </span>
          {actions.map((action) => (
            <Button
              key={action.label}
              onClick={() => {
                setChosen(action);
              }}
            >
              {createElement(ACTION_ICONS[action.icon], { size: 'button' })}
              {action.label}
            </Button>
          ))}
        </nav>
      ) : (
        <Menu
          heading={messages.guided.commonRequests}
          align="start"
          trigger={
            <Button className="self-start">
              <NewRequestIcon size="button" />
              {messages.guided.commonRequests}
            </Button>
          }
        >
          {actions.map((action) => (
            <MenuItem
              key={action.label}
              title={action.label}
              leading={createElement(ACTION_ICONS[action.icon])}
              onSelect={() => {
                setChosen(action);
              }}
            />
          ))}
        </Menu>
      )}
      {chosen === null ? null : (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) close();
          }}
          title={messages.guided.commonRequests}
          titleHidden
          closeLabel={messages.close}
        >
          <GuidedActionForm
            projectId={projectId}
            action={chosen}
            target={{ kind: 'session', sessionId }}
            onSent={close}
            onBack={close}
          />
        </Dialog>
      )}
    </>
  );
}
