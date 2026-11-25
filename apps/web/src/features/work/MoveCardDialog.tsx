import type { BoardRules, MoveCheck, MoveOutcome } from '@crowd-control/protocol';
import {
  Badge,
  Banner,
  Button,
  Dialog,
  DoneIcon,
  MoveIcon,
  ProblemIcon,
  RadioGroup,
  RadioOption,
  Spinner,
  WarningIcon,
} from '@crowd-control/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { retryOnlyWhenTheServiceDidNotAnswer } from '../../lib/apiFailure.ts';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { destinationsOf } from './boardRules.ts';
import { useCardMove } from './useCardMove.ts';
import { workQueryKey } from './workViews.ts';

const words = messages.moveCard;

type Refusal = Extract<MoveCheck | MoveOutcome, { state: 'refused' }>;
type Stop = Extract<MoveOutcome, { state: 'stopped' }>;

function RefusalNotice({ refusal }: { refusal: Refusal }) {
  return (
    <Banner tone="danger" role="alert" icon={<ProblemIcon />}>
      <p className="font-medium">
        {refusal.code === 'moved_meanwhile' && refusal.status !== null
          ? words.movedMeanwhile(refusal.status)
          : words.refusals[refusal.code]}
      </p>
      {refusal.reason === null ? null : <p className="text-xs">{refusal.reason}</p>}
      {refusal.needsFields.length === 0 ? null : (
        <p className="text-xs">{words.needsFields(refusal.needsFields.join(', '))}</p>
      )}
    </Banner>
  );
}

function StopNotice({ stop }: { stop: Stop }) {
  return (
    <Banner tone="danger" role="alert" icon={<WarningIcon active />}>
      <p className="font-medium">
        {stop.status === null ? words.stoppedUnknown : words.stopped(stop.status)}
      </p>
      {stop.steps.length === 0 ? null : (
        <p className="text-xs">{words.steps(stop.steps.join('; '))}</p>
      )}
      {stop.reason === null ? null : <p className="text-xs">{stop.reason}</p>}
      {stop.needsFields.length === 0 ? null : (
        <p className="text-xs">{words.needsFields(stop.needsFields.join(', '))}</p>
      )}
    </Banner>
  );
}

function CheckNotice({ check }: { check: Extract<MoveCheck, { state: 'allowed' }> }) {
  return (
    <p className="flex items-center gap-1.5 text-xs text-ink-muted">
      {check.checkedByTheSkill ? <DoneIcon size="small" className="text-success-ink" /> : null}
      {check.checkedByTheSkill ? words.confirmed : words.willCheck}
    </p>
  );
}

export interface MoveCardDialogProps {
  projectId: string;
  card: { key: string; title: string; status: string };
  rules: BoardRules;
  destination?: string;
  onClose: () => void;
  onMoved: (status: string) => void;
}

export function MoveCardDialog({
  projectId,
  card,
  rules,
  destination: given,
  onClose,
  onMoved,
}: MoveCardDialogProps) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const cancel = useRef<HTMLButtonElement>(null);
  const [from, setFrom] = useState(card.status);
  const destinations = destinationsOf(rules, from);
  const [chosen, setChosen] = useState<string | null>(given ?? null);
  const only = destinations.length === 1 ? destinations[0] : undefined;
  const destination = chosen ?? only ?? null;
  const move = useCardMove(projectId, card.key, (status) => {
    onMoved(status);
    onClose();
  });
  const check = useQuery({
    queryKey: ['card-move-check', projectId, card.key, from, destination],
    queryFn: () => client.checkCardMove(projectId, card.key, { from, to: destination ?? '' }),
    enabled: destination !== null,
    staleTime: 0,
    gcTime: 0,
    retry: retryOnlyWhenTheServiceDidNotAnswer,
  });
  const allowed = check.data?.state === 'allowed' ? check.data : null;
  const refusedByCheck = check.data?.state === 'refused' ? check.data : null;
  const answered = move.outcome !== null || move.failed;
  const refused = move.outcome?.state === 'refused' ? move.outcome : refusedByCheck;
  const whereItIsNow = refused?.code === 'moved_meanwhile' ? refused.status : null;
  const close = () => {
    if (whereItIsNow !== null) {
      void queryClient.invalidateQueries({ queryKey: workQueryKey(projectId) });
    }
    onClose();
  };
  const canMove =
    destination !== null && allowed !== null && !check.isFetching && !move.moving && !answered;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !move.moving) close();
      }}
      onOpenAutoFocus={(event) => {
        if (given === undefined) return;
        event.preventDefault();
        cancel.current?.focus();
      }}
      title={words.title(card.key)}
      description={card.title}
      closeLabel={messages.close}
      size="sm"
      footer={
        <>
          <Button
            ref={cancel}
            variant="ghost"
            className="ml-auto"
            disabled={move.moving}
            onClick={close}
          >
            {answered ? messages.close : words.cancel}
          </Button>
          <Button
            variant="primary"
            disabled={!canMove}
            onClick={() => {
              if (destination !== null) move.start({ from, to: destination });
            }}
          >
            {move.moving
              ? words.moving
              : destination === null
                ? messages.board.moveTo
                : words.confirm(destination)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="flex flex-wrap items-center gap-2 text-dense text-ink-muted">
          {words.current}
          <Badge>{from}</Badge>
        </p>
        <RadioGroup
          label={words.destination}
          value={destination}
          disabled={move.moving}
          optionsClassName="flex flex-col gap-1"
          onValueChange={(value) => {
            if (whereItIsNow !== null) setFrom(whereItIsNow);
            move.forget();
            setChosen(value);
          }}
        >
          {destinations.map((name) => (
            <RadioOption key={name} value={name} label={name} />
          ))}
        </RadioGroup>
        {destination === null || refusedByCheck !== null || answered ? null : (
          <Banner tone="neutral" icon={<MoveIcon />}>
            <p className="font-medium">{words.whatHappens(card.key, from, destination)}</p>
            <p className="text-xs">{words.outward}</p>
            {rules.mover === 'claim' ? <p className="text-xs">{words.assigns}</p> : null}
          </Banner>
        )}
        <div role="status" className="contents">
          {destination !== null && check.isFetching ? (
            <p className="flex items-center gap-1.5 text-xs text-ink-muted">
              <Spinner />
              {words.checking}
            </p>
          ) : allowed !== null && !answered ? (
            <CheckNotice check={allowed} />
          ) : null}
        </div>
        {check.isError && !answered ? (
          <FailureNotice
            summary={words.checkFailed}
            error={check.error}
            onRetry={() => {
              void check.refetch();
            }}
          />
        ) : null}
        {refusedByCheck === null || answered || check.isFetching ? null : (
          <RefusalNotice refusal={refusedByCheck} />
        )}
        {move.outcome?.state === 'refused' ? <RefusalNotice refusal={move.outcome} /> : null}
        {move.outcome?.state === 'stopped' ? <StopNotice stop={move.outcome} /> : null}
        {move.failed ? <FailureNotice summary={words.failed} error={move.error} /> : null}
      </div>
    </Dialog>
  );
}
