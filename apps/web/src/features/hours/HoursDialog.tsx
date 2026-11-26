import { hoursToSuggest } from '@crowd-control/core';
import type { HoursEntryBody, HoursLogged, HoursPreview } from '@crowd-control/protocol';
import {
  Banner,
  Button,
  Dialog,
  DoneIcon,
  Select,
  SkeletonRows,
  TextArea,
  TextField,
  TimeIcon,
  WarningIcon,
} from '@crowd-control/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';

const SINGLE_CLICK = 1;
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { formatHours, formatRoughDuration } from '../../lib/format.ts';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { hoursOf, minutesAsDuration } from '../planning/planDays.ts';
import { DeleteHoursEntry } from './DeleteHoursEntry.tsx';
import { formatEntryTime, workItemHoursQueryKey } from './hoursQueries.ts';

const words = messages.hours;

interface Checked {
  preview: HoursPreview;
  body: HoursEntryBody;
}

export interface HoursDialogProps {
  projectId: string;
  cardKey: string;
  cardTitle: string;
  onClose: () => void;
}

export function HoursDialog({ projectId, cardKey, cardTitle, onClose }: HoursDialogProps) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const [chosenCard, setChosenCard] = useState<string | null>(null);
  const [hoursText, setHoursText] = useState('');
  const [description, setDescription] = useState('');
  const [checked, setChecked] = useState<Checked | null>(null);
  const [logged, setLogged] = useState<HoursLogged | null>(null);
  const posting = useRef(false);
  const alreadyLoggedHeading = useRef<HTMLHeadingElement>(null);

  const cards = useQuery({
    queryKey: ['hours-cards', projectId, cardKey],
    queryFn: () => client.hoursCards(projectId, cardKey),
  });
  const preview = useMutation({
    mutationFn: (body: HoursEntryBody) => client.previewHours(projectId, cardKey, body),
    onSuccess: (answer, body) => {
      setChecked({ preview: answer, body });
    },
  });
  const post = useMutation({
    mutationFn: ({ preview: told, body }: Checked) =>
      client.logHours(projectId, cardKey, { ...body, previewId: told.previewId }),
    onSuccess: (answer) => {
      setLogged(answer);
      void queryClient.invalidateQueries({ queryKey: workItemHoursQueryKey(projectId, cardKey) });
    },
    onSettled: () => {
      posting.current = false;
    },
  });

  const found = cards.data;
  const hoursCard = chosenCard ?? found?.suggested ?? found?.cards[0]?.id ?? null;
  const cardName = found?.cards.find((card) => card.id === hoursCard)?.name ?? hoursCard ?? '';
  const hours = hoursOf(hoursText);
  const asked: HoursEntryBody | null =
    hoursCard !== null && typeof hours === 'number' && description.trim() !== ''
      ? { hoursCard, hours, description: description.trim(), start: null }
      : null;
  const suggestion = found ? hoursToSuggest(found.workedMinutes) : 0;

  const rereadAfterDeleting = (seen: Checked, entryId: string | null) => {
    setChecked({
      ...seen,
      preview: {
        ...seen.preview,
        alreadyLogged: seen.preview.alreadyLogged.filter((entry) => entry.id !== entryId),
      },
    });
    preview.mutate(seen.body);
    void queryClient.invalidateQueries({ queryKey: workItemHoursQueryKey(projectId, cardKey) });
    alreadyLoggedHeading.current?.focus();
  };

  const confirm = () => {
    if (checked === null || posting.current) return;
    posting.current = true;
    post.mutate(checked);
  };

  const footer = logged ? (
    <Button variant="primary" className="ml-auto" onClick={onClose}>
      {messages.close}
    </Button>
  ) : checked ? (
    <>
      <Button
        disabled={post.isPending}
        onClick={() => {
          setChecked(null);
          post.reset();
        }}
      >
        {words.back}
      </Button>
      <Button
        variant="primary"
        className="ml-auto"
        disabled={post.isPending}
        onClick={(event) => {
          if (event.detail > SINGLE_CLICK) return;
          confirm();
        }}
      >
        <TimeIcon size="button" />
        {post.isPending ? words.posting : words.post(formatHours(checked.body.hours))}
      </Button>
    </>
  ) : (
    <Button
      variant="primary"
      className="ml-auto"
      disabled={asked === null || preview.isPending}
      onClick={() => {
        if (asked) preview.mutate(asked);
      }}
    >
      {preview.isPending ? words.checking : words.check}
    </Button>
  );

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={words.title(cardKey)}
      description={words.description}
      closeLabel={messages.close}
      {...(found?.available === true ? { footer } : {})}
    >
      {cards.isPending ? (
        <SkeletonRows label={words.loading} rows={3} />
      ) : cards.isError ? (
        <FailureNotice
          summary={words.loadFailed}
          error={cards.error}
          onRetry={() => {
            void cards.refetch();
          }}
        />
      ) : !cards.data.available ? (
        <p className="text-dense text-ink-muted">{words.unavailable}</p>
      ) : logged ? (
        <span role="status" className="contents">
          {logged.logged ? (
            <Banner tone="success" icon={<DoneIcon />}>
              {words.logged(formatHours(checked?.body.hours ?? 0), cardName)}
            </Banner>
          ) : (
            <Banner tone="danger" icon={<WarningIcon active />}>
              {words.notConfirmed}
            </Banner>
          )}
        </span>
      ) : checked ? (
        <div className="flex flex-col gap-4">
          <Banner tone="neutral" icon={<TimeIcon />}>
            <p className="font-medium">
              {words.confirm(formatHours(checked.body.hours), cardName)}
            </p>
            <p className="text-pretty">{checked.preview.description}</p>
            <p className="text-xs">{words.confirmEndsNow}</p>
            <p className="text-xs">{words.confirmWarning}</p>
          </Banner>
          <section aria-label={words.alreadyLogged} className="flex flex-col gap-1">
            <h3
              ref={alreadyLoggedHeading}
              tabIndex={-1}
              className="text-xs font-semibold tracking-label text-ink-muted uppercase outline-none"
            >
              {words.alreadyLogged}
            </h3>
            {checked.preview.alreadyLogged.length === 0 ? (
              <p className="text-dense text-ink-muted">{words.nothingLogged}</p>
            ) : (
              <ul className="flex flex-col gap-1 text-dense">
                {checked.preview.alreadyLogged.map((entry, index) => (
                  <li
                    key={entry.id ?? `${String(index)}-${entry.at ?? ''}`}
                    className="flex flex-wrap items-baseline gap-x-2 gap-y-1 tabular-nums"
                  >
                    <span className="wrap-break-word">
                      {entry.at === null ? '' : `${formatEntryTime(entry.at)} · `}
                      {words.entry(formatHours(entry.hours), entry.description)}
                    </span>
                    {checked.preview.canDelete && entry.id !== null ? (
                      <DeleteHoursEntry
                        projectId={projectId}
                        cardKey={cardKey}
                        hoursCard={checked.preview.hoursCard}
                        entryId={entry.id}
                        entry={entry}
                        onDeleted={() => {
                          rereadAfterDeleting(checked, entry.id);
                        }}
                      />
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
          {post.isError ? <FailureNotice summary={words.failed} error={post.error} /> : null}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-dense text-ink-muted">{cardTitle}</p>
          {cards.data.cards.length === 0 ? (
            <p className="text-dense text-ink-muted">{words.noCards}</p>
          ) : (
            <Select
              label={words.cardLabel}
              value={hoursCard ?? ''}
              options={cards.data.cards.map((card) => ({
                value: card.id,
                label: card.id === cards.data.suggested ? words.suggested(card.name) : card.name,
              }))}
              onValueChange={setChosenCard}
            />
          )}
          {cards.data.problem === null ? null : (
            <p className="text-xs text-ink-muted">{words.searchProblem}</p>
          )}
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-32">
              <TextField
                label={words.hoursLabel}
                inputMode="decimal"
                value={hoursText}
                onChange={(event) => {
                  setHoursText(event.target.value);
                }}
              />
            </div>
            {suggestion > 0 ? (
              <Button
                onClick={() => {
                  setHoursText(formatHours(suggestion));
                }}
              >
                {words.useMeasured(formatHours(suggestion))}
              </Button>
            ) : null}
          </div>
          {cards.data.workedMinutes > 0 ? (
            <p className="text-xs text-ink-muted tabular-nums">
              {(cards.data.workedSince === null ? words.measured : words.measuredSince)(
                formatRoughDuration(minutesAsDuration(cards.data.workedMinutes)),
              )}
            </p>
          ) : null}
          <TextArea
            label={words.descriptionLabel}
            hint={words.descriptionHint}
            rows={3}
            value={description}
            onChange={(event) => {
              setDescription(event.target.value);
            }}
          />
          {preview.isError ? (
            <FailureNotice summary={words.checkFailed} error={preview.error} />
          ) : null}
        </div>
      )}
    </Dialog>
  );
}
