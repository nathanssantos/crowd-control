import { Button, Coachmark } from '@crowd-control/ui';
import { useBreakpoint } from '../lib/useBreakpoint.ts';
import { messages } from '../messages.ts';
import type { GuideRunner } from './useGuideRunner.ts';

export function GuideLayer({ runner }: { runner: GuideRunner }) {
  const wide = useBreakpoint('shell');
  const { active } = runner.state;
  const { step } = runner;
  if (!active || !step) return null;
  const isLast = active.index === active.steps.length - 1;
  const canGoNext = step.advance === 'next' || active.targetMissing;
  const target = active.targetMissing ? null : runner.geometry.target;
  const { offerGuide } = step;
  return (
    <>
      <div aria-live="polite" className="sr-only">
        {step.title}
      </div>
      <Coachmark
        key={`${active.guide.id}:${step.id}:${runner.geometry.dialogsOpenedDuringStep}`}
        target={target}
        viewport={runner.geometry.viewport}
        sheet={!wide}
        {...(step.placement === undefined ? {} : { side: step.placement })}
        title={step.title}
        progress={messages.guide.progress(active.index + 1, active.steps.length)}
        takeFocus={() => !runner.targetHoldsFocus()}
        onEscape={runner.exit}
        onTabOut={target === null ? null : runner.focusTarget}
        actions={
          <>
            <Button variant="ghost" size="sm" className="mr-auto" onClick={runner.exit}>
              {messages.guide.exit}
            </Button>
            {active.index > 0 ? (
              <Button size="sm" onClick={runner.back}>
                {messages.guide.back}
              </Button>
            ) : null}
            {step.optional === true ? (
              <Button size="sm" onClick={runner.skip}>
                {messages.guide.skip}
              </Button>
            ) : null}
            {offerGuide === undefined ? null : (
              <Button
                size="sm"
                onClick={() => {
                  runner.start(offerGuide);
                }}
              >
                {messages.guide.start}
              </Button>
            )}
            {canGoNext ? (
              <Button variant="primary" size="sm" onClick={runner.next}>
                {isLast ? messages.guide.finish : messages.guide.next}
              </Button>
            ) : null}
          </>
        }
      >
        <p>{step.body}</p>
      </Coachmark>
    </>
  );
}
