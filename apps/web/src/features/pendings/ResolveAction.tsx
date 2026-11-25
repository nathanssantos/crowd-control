import { Button, CheckIcon, IconButton, Tooltip } from '@crowd-control/ui';
import { messages } from '../../messages.ts';
import { useWaitingItem } from './useWaitingItem.ts';

const words = messages.pendings;

export interface ResolveActionProps {
  waitingKey: string;
  reference: string;
  iconOnly: boolean;
  onResolved: () => void;
}

export function ResolveAction({ waitingKey, reference, iconOnly, onResolved }: ResolveActionProps) {
  const dismissal = useWaitingItem('dismiss', waitingKey, onResolved);
  const label = words.resolveNamed(reference);
  return (
    <>
      <span className="ml-auto inline-flex">
        {iconOnly ? (
          <IconButton
            size="sm"
            label={label}
            tooltip={`${words.resolve}. ${words.resolveHint}`}
            disabled={dismissal.changing}
            onClick={dismissal.start}
          >
            <CheckIcon />
          </IconButton>
        ) : (
          <Tooltip content={words.resolveHint}>
            <Button
              size="sm"
              variant="ghost"
              aria-label={label}
              disabled={dismissal.changing}
              onClick={dismissal.start}
            >
              <CheckIcon />
              {words.resolve}
            </Button>
          </Tooltip>
        )}
      </span>
      {dismissal.failed ? (
        <span role="alert" className="basis-full text-xs text-danger-ink">
          {words.resolveFailed}
        </span>
      ) : null}
    </>
  );
}
