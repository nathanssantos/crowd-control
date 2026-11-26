import type { WorkAction } from '@crowd-control/protocol';
import { Button } from '@crowd-control/ui';
import { createElement, useId } from 'react';
import { messages } from '../../messages.ts';
import { ACTION_ICONS } from '../work/workActions.ts';

export interface CommonRequestsProps {
  actions: WorkAction[];
  onChoose: (action: WorkAction) => void;
}

export function CommonRequests({ actions, onChoose }: CommonRequestsProps) {
  const headingId = useId();
  if (actions.length === 0) return null;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h3 id={headingId} className="text-sm font-semibold">
        {messages.guided.commonRequests}
      </h3>
      <p className="text-xs text-ink-muted">{messages.guided.commonRequestsHint}</p>
      <ul className="flex flex-wrap gap-2">
        {actions.map((action) => (
          <li key={action.label}>
            <Button
              size="lg"
              onClick={() => {
                onChoose(action);
              }}
            >
              {createElement(ACTION_ICONS[action.icon], { size: 'button' })}
              {action.label}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
