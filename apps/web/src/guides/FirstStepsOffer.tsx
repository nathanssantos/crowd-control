import { Button, Dialog, FirstStepsIcon } from '@crowd-control/ui';
import { useState } from 'react';
import { messages } from '../messages.ts';
import { usePanelStore } from '../panelContext.ts';
import { FIRST_STEPS_GUIDE_ID } from './guideIds.ts';
import { dismissFirstSteps, firstStepsDismissed } from './progress.ts';

export interface FirstStepsOfferProps {
  guideRunning: boolean;
  onStart: (guideId: string) => void;
}

export function FirstStepsOffer({ guideRunning, onStart }: FirstStepsOfferProps) {
  const hasProject = usePanelStore((state) => Object.keys(state.workspace.projects).length > 0);
  const [dismissed, setDismissed] = useState(firstStepsDismissed);

  const dismiss = () => {
    dismissFirstSteps();
    setDismissed(true);
  };

  if (hasProject || dismissed || guideRunning) return null;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) dismiss();
      }}
      title={messages.guide.firstRunTitle}
      description={messages.guide.firstRunBody}
      closeLabel={messages.close}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={dismiss}>
            {messages.guide.firstRunDismiss}
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              dismiss();
              onStart(FIRST_STEPS_GUIDE_ID);
            }}
          >
            {messages.guide.firstRunStart}
          </Button>
        </>
      }
    >
      <FirstStepsIcon size="illustration" className="self-center text-accent-ink" />
    </Dialog>
  );
}
