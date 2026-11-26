import type { HoursDeletionPreview, LoggedHours } from '@crowd-control/protocol';
import { Banner, Button, Dialog, RemoveIcon, TimeIcon } from '@crowd-control/ui';
import { useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { ApiError } from '../../api/errors.ts';
import { formatHours } from '../../lib/format.ts';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { formatEntryTime } from './hoursQueries.ts';

const words = messages.hours;
const SINGLE_CLICK = 1;

export interface DeleteHoursEntryProps {
  projectId: string;
  cardKey: string;
  hoursCard: string;
  entryId: string;
  entry: LoggedHours;
  onDeleted: () => void;
}

function nameOf(entry: LoggedHours): string {
  const hours = formatHours(entry.hours);
  return entry.at === null
    ? words.deleteUndatedEntry(hours)
    : words.deleteEntry(formatEntryTime(entry.at), hours);
}

function whenAndHours(entry: LoggedHours): string {
  const hours = `${formatHours(entry.hours)} h`;
  return entry.at === null ? hours : `${formatEntryTime(entry.at)} · ${hours}`;
}

function problemOf(error: unknown): string {
  return error instanceof ApiError ? error.message : words.deleteFailed;
}

export function DeleteHoursEntry({
  projectId,
  cardKey,
  hoursCard,
  entryId,
  entry,
  onDeleted,
}: DeleteHoursEntryProps) {
  const client = useApiClient();
  const [checked, setChecked] = useState<HoursDeletionPreview | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const deleting = useRef(false);
  const deleted = useRef(false);

  const check = useMutation({
    mutationFn: () => client.previewHoursDeletion(projectId, cardKey, entryId, { hoursCard }),
    onSuccess: setChecked,
    onError: (error) => {
      setProblem(problemOf(error));
    },
  });
  const removal = useMutation({
    mutationFn: (previewId: string) =>
      client.deleteHoursEntry(projectId, cardKey, entryId, { previewId }),
    onSuccess: (answer) => {
      deleted.current = answer.deleted;
      if (!answer.deleted) setProblem(words.deleteNotConfirmed);
      setChecked(null);
    },
    onError: (error) => {
      setProblem(problemOf(error));
      setChecked(null);
    },
    onSettled: () => {
      deleting.current = false;
    },
  });

  const start = () => {
    if (check.isPending) return;
    setProblem(null);
    check.mutate();
  };

  const confirm = (previewId: string) => {
    if (deleting.current) return;
    deleting.current = true;
    removal.mutate(previewId);
  };

  return (
    <>
      <span className="ml-auto inline-flex">
        <Button
          ref={trigger}
          size="sm"
          variant="ghost"
          aria-label={nameOf(entry)}
          aria-disabled={check.isPending}
          onClick={start}
        >
          <RemoveIcon />
          {check.isPending ? words.deleteChecking : words.deleteAction}
        </Button>
      </span>
      {problem === null ? null : (
        <span role="alert" className="basis-full text-xs wrap-break-word text-danger-ink">
          {problem}
        </span>
      )}
      {checked === null ? null : (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !removal.isPending) setChecked(null);
          }}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            cancel.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (deleted.current) {
              deleted.current = false;
              onDeleted();
              return;
            }
            trigger.current?.focus();
          }}
          title={words.deleteTitle}
          description={words.deleteDescription}
          closeLabel={messages.close}
          size="sm"
          footer={
            <>
              <Button
                ref={cancel}
                variant="ghost"
                className="ml-auto"
                disabled={removal.isPending}
                onClick={() => {
                  setChecked(null);
                }}
              >
                {words.deleteCancel}
              </Button>
              <Button
                variant="danger"
                disabled={removal.isPending}
                onClick={(event) => {
                  if (event.detail > SINGLE_CLICK) return;
                  confirm(checked.previewId);
                }}
              >
                <RemoveIcon size="button" />
                {removal.isPending ? words.deleting : words.deleteConfirm}
              </Button>
            </>
          }
        >
          <Banner tone="neutral" icon={<TimeIcon />}>
            <p className="font-medium tabular-nums">{whenAndHours(checked.entry)}</p>
            <p className="text-pretty wrap-break-word">{checked.entry.description}</p>
          </Banner>
        </Dialog>
      )}
    </>
  );
}
