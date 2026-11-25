import type { PlanEntry } from '@crowd-control/core';
import type { PlannableItem } from '@crowd-control/protocol';
import {
  Badge,
  EarlierIcon,
  IconButton,
  LaterIcon,
  Menu,
  MenuItem,
  MenuSeparator,
  MoreIcon,
  PlanIcon,
  RemoveIcon,
  TextField,
  TextLink,
  TimeIcon,
} from '@crowd-control/ui';
import { type KeyboardEvent, useState } from 'react';
import { Link } from 'react-router';
import { formatHours, formatRoughDuration } from '../../lib/format.ts';
import { isExternalHref } from '../../lib/links.ts';
import { messages } from '../../messages.ts';
import { workItemPath } from '../work/workViews.ts';
import { dayLabel, hoursAsMinutes, minutesAsDuration, minutesAsHours } from './planDays.ts';

const words = messages.planning;

export interface PlanRowActions {
  days: string[];
  today: string;
  onPlan: (key: string, day: string | null) => void;
  onStep: (key: string, step: -1 | 1) => void;
  onEstimate: (key: string, minutes: number | null) => void;
  onLogHours: (item: PlannableItem) => void;
  canLogHours: (item: PlannableItem) => boolean;
}

export interface PlanEntryRowProps extends PlanRowActions {
  entry: PlanEntry;
  projectName: string;
  position: number | null;
  first: boolean;
  last: boolean;
}

function referenceOf(entry: PlanEntry): string {
  return entry.item?.reference ?? entry.key.split(':').at(-1) ?? entry.key;
}

function EstimateField({
  entry,
  reference,
  onEstimate,
}: {
  entry: PlanEntry;
  reference: string;
  onEstimate: (minutes: number | null) => void;
}) {
  const given = entry.estimate?.from === 'person' ? entry.estimate.minutes : null;
  const shown = given === null ? '' : formatHours(minutesAsHours(given));
  const [text, setText] = useState(shown);
  const [seen, setSeen] = useState(shown);
  if (seen !== shown) {
    setSeen(shown);
    setText(shown);
  }

  const commit = () => {
    const minutes = hoursAsMinutes(text);
    if (minutes === 'invalid') {
      setText(shown);
      return;
    }
    if (minutes !== given) onEstimate(minutes);
  };

  return (
    <div className="w-24 shrink-0">
      <TextField
        label={words.estimateLabel(reference)}
        labelHidden
        inputMode="decimal"
        value={text}
        placeholder="h"
        onChange={(event) => {
          setText(event.target.value);
        }}
        onBlur={commit}
        onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
          if (event.key === 'Enter') commit();
        }}
      />
    </div>
  );
}

export function PlanEntryRow(props: PlanEntryRowProps) {
  const { entry, projectName, position, first, last, days, today } = props;
  const { item } = entry;
  const reference = referenceOf(entry);
  const planned = entry.plannedFor;
  const otherDays = days.filter((day) => day !== planned);
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-2 py-2.5">
      {position === null ? null : (
        <span aria-hidden="true" className="w-5 pt-2 text-xs text-ink-muted tabular-nums">
          {position}.
        </span>
      )}
      <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1">
        {item === null ? (
          <span className="flex flex-col gap-0.5">
            <span className="font-mono text-xs font-medium">{reference}</span>
            <span className="text-dense text-ink-muted">{words.goneHint}</span>
          </span>
        ) : item.boardKey !== null ? (
          <Link
            to={workItemPath(item.projectId, item.boardKey)}
            className="rounded-sm text-sm font-medium text-pretty hover:underline"
          >
            {item.title}
          </Link>
        ) : (
          <span className="text-sm font-medium text-pretty">{item.title}</span>
        )}
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
          {item === null ? (
            <Badge tone="attention">{words.gone}</Badge>
          ) : (
            <>
              {item.url !== null && isExternalHref(item.url) ? (
                <TextLink
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono text-xs"
                >
                  {item.reference}
                </TextLink>
              ) : (
                <span className="font-mono">{item.reference}</span>
              )}
              <span>{words.kinds[item.kind]}</span>
              <Badge>{item.status.raw}</Badge>
            </>
          )}
          <span>{projectName}</span>
          {entry.workedMinutes > 0 ? (
            <span className="tabular-nums">
              {words.worked(formatRoughDuration(minutesAsDuration(entry.workedMinutes)))}
            </span>
          ) : null}
          {entry.estimate?.from === 'measured' ? (
            <Badge tone="accent">
              {words.measuredEstimate(
                formatRoughDuration(minutesAsDuration(entry.estimate.minutes)),
              )}
            </Badge>
          ) : null}
        </span>
      </div>
      <div className="flex items-center gap-1">
        <EstimateField
          entry={entry}
          reference={reference}
          onEstimate={(minutes) => {
            props.onEstimate(entry.key, minutes);
          }}
        />
        {planned === null || planned < today ? null : (
          <>
            <IconButton
              label={words.moveUp(reference)}
              variant="ghost"
              disabled={first}
              onClick={() => {
                props.onStep(entry.key, -1);
              }}
            >
              <EarlierIcon size="button" />
            </IconButton>
            <IconButton
              label={words.moveDown(reference)}
              variant="ghost"
              disabled={last}
              onClick={() => {
                props.onStep(entry.key, 1);
              }}
            >
              <LaterIcon size="button" />
            </IconButton>
          </>
        )}
        <Menu
          heading={planned === null ? words.planFor : words.moveTo}
          trigger={
            <IconButton label={words.menu(reference)} variant="ghost">
              <MoreIcon size="button" />
            </IconButton>
          }
        >
          {otherDays.map((day) => (
            <MenuItem
              key={day}
              title={dayLabel(day, today)}
              leading={<PlanIcon />}
              onSelect={() => {
                props.onPlan(entry.key, day);
              }}
            />
          ))}
          {planned === null ? null : (
            <MenuItem
              title={words.unplan}
              leading={<RemoveIcon />}
              onSelect={() => {
                props.onPlan(entry.key, null);
              }}
            />
          )}
          {item !== null && props.canLogHours(item) ? (
            <>
              <MenuSeparator />
              <MenuItem
                title={words.logHours}
                leading={<TimeIcon />}
                onSelect={() => {
                  props.onLogHours(item);
                }}
              />
            </>
          ) : null}
        </Menu>
      </div>
    </li>
  );
}
