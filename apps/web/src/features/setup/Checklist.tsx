import type { SetupStepState } from '@crowd-control/core';
import {
  Collapsible,
  cx,
  DoneIcon,
  IdleIcon,
  PendingIcon,
  StateChip,
  type Tone,
  WarningIcon,
} from '@crowd-control/ui';
import type { ReactNode } from 'react';
import { messages } from '../../messages.ts';

export interface ChecklistStep {
  id: string;
  title: string;
  state: SetupStepState;
  content: ReactNode;
}

export interface ChecklistProps {
  label: string;
  steps: ChecklistStep[];
  suggestedId: string | null;
  opened: Readonly<Record<string, boolean>>;
  onToggle: (stepId: string, open: boolean) => void;
}

const STATE_LOOKS: Record<SetupStepState, { tone: Tone; icon: ReactNode }> = {
  unknown: { tone: 'neutral', icon: <PendingIcon size="small" /> },
  ready: { tone: 'success', icon: <DoneIcon size="small" /> },
  missing: { tone: 'neutral', icon: <WarningIcon size="small" active /> },
  optional: { tone: 'neutral', icon: <IdleIcon size="small" /> },
};

interface ChecklistItemProps {
  step: ChecklistStep;
  position: number;
  last: boolean;
  open: boolean;
  onToggle: ChecklistProps['onToggle'];
}

function ChecklistItem({ step, position, last, open, onToggle }: ChecklistItemProps) {
  return (
    <li data-step={step.id} className="relative flex gap-3 pb-4 last:pb-0">
      {last ? null : (
        <span
          aria-hidden="true"
          className="absolute top-8 bottom-0 left-3.5 w-px -translate-x-1/2 bg-line"
        />
      )}
      <span
        aria-hidden="true"
        className={cx(
          'relative mt-1 inline-flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-medium tabular-nums',
          step.state === 'ready'
            ? 'border-success bg-success-soft text-success-ink'
            : 'border-line-strong bg-canvas text-ink-muted',
        )}
      >
        {position}
      </span>
      <section
        aria-label={step.title}
        className="min-w-0 flex-1 rounded-lg border border-line bg-surface"
      >
        <Collapsible
          open={open}
          onOpenChange={(opening) => {
            onToggle(step.id, opening);
          }}
          triggerClassName="min-h-9 px-3 py-1.5 max-shell:min-h-11"
          contentClassName="px-3"
          summary={
            <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <span className="text-dense font-semibold">{step.title}</span>
              <StateChip
                tone={STATE_LOOKS[step.state].tone}
                icon={STATE_LOOKS[step.state].icon}
                label={messages.setup.stepStates[step.state]}
              />
            </span>
          }
        >
          <div className="flex flex-col gap-4 pt-1 pb-4">{step.content}</div>
        </Collapsible>
      </section>
    </li>
  );
}

export function Checklist({ label, steps, suggestedId, opened, onToggle }: ChecklistProps) {
  return (
    <ol aria-label={label} className="flex flex-col">
      {steps.map((step, index) => (
        <ChecklistItem
          key={step.id}
          step={step}
          position={index + 1}
          last={index === steps.length - 1}
          open={opened[step.id] ?? step.id === suggestedId}
          onToggle={onToggle}
        />
      ))}
    </ol>
  );
}
