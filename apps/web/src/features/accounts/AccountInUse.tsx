import { accountInUse, limitsInEffect, type UsageLimit } from '@crowd-control/core';
import { DEFAULT_ACCOUNT_SWITCHING } from '@crowd-control/protocol';
import { Button, cx, FOCUS_RING, WarningIcon } from '@crowd-control/ui';
import { useId, useState } from 'react';
import { useCurrentTime } from '../../lib/useNow.ts';
import { messages } from '../../messages.ts';
import { useApiClient, usePanelStore } from '../../panelContext.ts';
import {
  accountLabel,
  backAt,
  percentUsed,
  saysSomething,
  type UsageState,
  usageStateOf,
  windowName,
  windowsInReadingOrder,
} from './accountWords.ts';
import { useAccountChanges } from './useAccountChanges.ts';

const words = messages.accounts;
const MS_PER_MINUTE = 1000 * 60; // 1 min
const STALE_AFTER_MINUTES = 15;
const READ_USAGE = 'read-usage';

const FILL_TONES: Record<UsageState, string> = {
  room: 'bg-accent',
  near_limit: 'bg-ink',
  at_limit: 'bg-danger',
  overage: 'bg-danger',
};

const WORD_TONES: Record<UsageState, string> = {
  room: 'text-ink-muted',
  near_limit: 'text-ink',
  at_limit: 'text-danger-ink',
  overage: 'text-danger-ink',
};

function UsageRow({ limit, sessionThreshold }: { limit: UsageLimit; sessionThreshold: number }) {
  const name = windowName(limit);
  const used = percentUsed(limit);
  const state = usageStateOf(limit, sessionThreshold);
  const back = backAt(limit);
  return (
    <span className="flex flex-col gap-1 text-xs">
      <span className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 truncate text-ink-muted">{name}</span>
        {used === null ? null : (
          <span className={cx('shrink-0 tabular-nums', WORD_TONES[state])}>
            {words.percent(used)}
          </span>
        )}
      </span>
      {used === null ? null : (
        <span
          role="progressbar"
          aria-label={name}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={used}
          className="relative h-1 overflow-hidden rounded-full bg-raised"
        >
          <span
            className={cx('absolute inset-y-0 left-0 rounded-full', FILL_TONES[state])}
            style={{ width: `${String(used)}%` }}
          />
        </span>
      )}
      {state === 'room' && back === null ? null : (
        <span className="flex flex-wrap items-center gap-x-1.5 text-ink-muted">
          {state === 'room' ? null : (
            <span className={cx('inline-flex items-center gap-1', WORD_TONES[state])}>
              <WarningIcon size="small" />
              {words.usageStates[state]}
            </span>
          )}
          {back === null ? null : <span className="tabular-nums">{back}</span>}
        </span>
      )}
    </span>
  );
}

function minutesSinceTheReading(limits: UsageLimit[], now: number): number {
  const readAt = Math.max(...limits.map((limit) => Date.parse(limit.observedAt)));
  return Math.floor((now - readAt) / MS_PER_MINUTE);
}

export function AccountInUse({ onOpen }: { onOpen: () => void }) {
  const workspace = usePanelStore((state) => state.workspace);
  const client = useApiClient();
  const reading = useAccountChanges();
  const [askedToRead, setAskedToRead] = useState(false);
  const emailId = useId();
  const usageId = useId();
  const now = useCurrentTime();
  const moment = new Date(now);
  const account = accountInUse(workspace, moment);
  if (account === null) return null;
  const limits = windowsInReadingOrder(
    limitsInEffect(workspace, account.id, moment).filter(saysSomething),
  );
  const { sessionThreshold } = workspace.settings.accountSwitching ?? DEFAULT_ACCOUNT_SWITCHING;
  const label = accountLabel(account);
  const { identity } = account;
  const title = identity?.plan ? `${label} · ${identity.plan}` : label;
  const unread = limits.length === 0;
  const minutes = unread ? 0 : minutesSinceTheReading(limits, now);
  const busy = reading.busyKey === READ_USAGE;
  const failed = reading.failedAccountId === account.id;
  return (
    <div
      data-tour="account-in-use"
      className="flex flex-col gap-1 rounded-md border border-line bg-surface p-1"
    >
      <button
        type="button"
        aria-label={words.inUseName(title)}
        aria-describedby={`${emailId} ${usageId}`}
        onClick={onOpen}
        className={cx(
          'flex flex-col gap-2 rounded-sm px-1.5 py-1 text-left',
          'transition-colors duration-150 hover:bg-raised',
          FOCUS_RING,
        )}
      >
        <span className="flex flex-col">
          <span className="truncate text-xs font-medium">{title}</span>
          <span
            id={emailId}
            className={cx('truncate text-xs text-ink-muted', identity?.email && 'font-mono')}
          >
            {identity?.email ? identity.email : words.nobodySignedIn}
          </span>
        </span>
        <span id={usageId} className="flex flex-col gap-2">
          {limits.map((limit) => (
            <UsageRow key={limit.limitType} limit={limit} sessionThreshold={sessionThreshold} />
          ))}
          {unread ? (
            <span className="text-xs text-ink-muted">
              {askedToRead && !busy && !failed ? words.usageNotInformed : words.usageUnread}
            </span>
          ) : minutes >= STALE_AFTER_MINUTES ? (
            <span className="text-xs text-ink-muted tabular-nums">{words.readAgo(minutes)}</span>
          ) : null}
        </span>
      </button>
      {unread ? (
        <Button
          size="sm"
          variant="ghost"
          className="self-start"
          disabled={busy}
          onClick={() => {
            reading.start(
              {
                key: READ_USAGE,
                accountId: account.id,
                run: () => client.checkAccount(account.id),
              },
              () => {
                setAskedToRead(true);
              },
            );
          }}
        >
          {busy ? words.readingUsage : words.readUsage}
        </Button>
      ) : null}
      {unread && failed ? (
        <span role="alert" className="px-1.5 pb-1 text-xs text-danger-ink">
          {words.readUsageFailed}
        </span>
      ) : null}
    </div>
  );
}
