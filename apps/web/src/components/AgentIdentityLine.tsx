import { Badge, cx, Tooltip } from '@crowd-control/ui';
import type { ReactNode } from 'react';
import { type AgentIdentityView, takesNoEffortLevel } from '../lib/agentIdentity.ts';
import { useGuidedMode } from '../lib/useGuidedMode.ts';
import { useKnownModels } from '../lib/useKnownModels.ts';
import { messages } from '../messages.ts';

function Separator() {
  return (
    <span aria-hidden="true" className="text-line-strong">
      ·
    </span>
  );
}

function Noted({ hint, spoken, children }: { hint: string; spoken: string; children: ReactNode }) {
  return (
    <Tooltip content={hint}>
      <span className="border-b border-dashed border-line-strong">
        {children}
        <span className="sr-only"> ({spoken})</span>
      </span>
    </Tooltip>
  );
}

function Assumed({ children }: { children: ReactNode }) {
  return (
    <Noted hint={messages.agent.assumedHint} spoken={messages.agent.assumed}>
      {children}
    </Noted>
  );
}

export interface AgentIdentityLineProps {
  identity: AgentIdentityView;
  stacked?: boolean;
  className?: string;
}

export function AgentIdentityLine({
  identity,
  stacked = false,
  className,
}: AgentIdentityLineProps) {
  const models = useKnownModels();
  const guided = useGuidedMode();
  if (guided) {
    return <span className={cx('text-xs font-medium text-ink', className)}>{identity.name}</span>;
  }
  const model = <span className="font-mono text-ink">{identity.model}</span>;
  const effort = (
    <span>
      {messages.agent.effort} <span className="text-ink">{identity.effort}</span>
    </span>
  );
  const withoutEffortLevel = takesNoEffortLevel(identity, models);
  return (
    <span
      className={cx(
        'inline-flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-xs text-ink-muted',
        className,
      )}
    >
      <span className={cx('font-medium text-ink', stacked && 'basis-full')}>{identity.name}</span>
      {identity.model === null ? null : (
        <>
          {stacked ? null : <Separator />}
          <span className="sr-only">{messages.agent.model}:</span>
          {identity.modelAssumed ? <Assumed>{model}</Assumed> : model}
        </>
      )}
      {identity.effort === null && !withoutEffortLevel ? null : (
        <>
          {stacked && identity.model === null ? null : <Separator />}
          {withoutEffortLevel ? (
            <span>{messages.agent.noEffortLevel}</span>
          ) : identity.effortAssumed ? (
            <Assumed>{effort}</Assumed>
          ) : identity.effortNote === undefined ? (
            effort
          ) : (
            <Noted hint={identity.effortNote} spoken={identity.effortNote}>
              {effort}
            </Noted>
          )}
        </>
      )}
      {identity.level === undefined ? null : (
        <Badge>{messages.engine.profileTags[identity.level]}</Badge>
      )}
    </span>
  );
}
