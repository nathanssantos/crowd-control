import type { ProjectView, UsageLimit } from '@crowd-control/core';
import { type Account, DEFAULT_ACCOUNT_ID } from '@crowd-control/protocol';
import {
  Button,
  Checkbox,
  Collapsible,
  DoneIcon,
  IconButton,
  IdleIcon,
  JumpToEndIcon,
  RefreshIcon,
  RemoveIcon,
  StateChip,
  StoppedIcon,
  Switch,
  TextField,
  UpLevelIcon,
  WarningIcon,
} from '@crowd-control/ui';
import { type ReactNode, useState } from 'react';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { messages } from '../../messages.ts';
import {
  accountLabel,
  type AvailabilityWord,
  availabilityWord,
  identityLine,
  limitSentence,
  saysSomething,
} from './accountWords.ts';
import type { AccountChanges } from './useAccountChanges.ts';

const words = messages.accounts;

const AVAILABILITY_ICONS: Record<AvailabilityWord, ReactNode> = {
  available: <DoneIcon size="small" />,
  near_limit: <WarningIcon size="small" />,
  exhausted: <StoppedIcon size="small" />,
  unread: <IdleIcon size="small" />,
};

export interface AccountRowActions {
  update: (
    account: Account,
    key: string,
    body: { label?: string; enabled?: boolean; allowedProjectIds?: string[] | null },
  ) => void;
  move: (account: Account, step: -1 | 1) => void;
  check: (account: Account) => void;
  askToRemove: (account: Account) => void;
}

export interface AccountRowProps {
  account: Account;
  position: number;
  total: number;
  limits: UsageLimit[];
  now: number;
  sessionThreshold: number;
  projects: ProjectView[];
  changes: AccountChanges;
  actions: AccountRowActions;
}

export function AccountRow({
  account,
  position,
  total,
  limits,
  now,
  sessionThreshold,
  projects,
  changes,
  actions,
}: AccountRowProps) {
  const label = accountLabel(account);
  const [name, setName] = useState(account.label);
  const availability = availabilityWord(limits, now, sessionThreshold);
  const busy = changes.busyKey !== null;
  const everyProject = account.allowedProjectIds === null;
  const allowed = account.allowedProjectIds ?? projects.map((project) => project.id);
  const typedName = name.trim();

  return (
    <li className="flex flex-col gap-2.5 rounded-lg border border-line bg-surface p-3">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <span
          aria-hidden="true"
          className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-raised text-xs font-medium tabular-nums"
        >
          {position}
        </span>
        <div className="flex min-w-0 flex-1 basis-48 flex-col gap-0.5">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm font-medium wrap-break-word">{label}</span>
            <StateChip
              tone="neutral"
              icon={AVAILABILITY_ICONS[availability]}
              label={words.availability[availability]}
            />
          </span>
          <span className="text-xs wrap-break-word text-ink-muted">{identityLine(account)}</span>
          {limits.filter(saysSomething).map((limit) => (
            <span key={limit.limitType} className="text-xs text-ink-muted tabular-nums">
              {limitSentence(limit)}
            </span>
          ))}
        </div>
        <span className="flex items-center gap-1">
          <IconButton
            label={words.moveUp(label)}
            size="sm"
            disabled={busy || position === 1}
            onClick={() => {
              actions.move(account, -1);
            }}
          >
            <UpLevelIcon />
          </IconButton>
          <IconButton
            label={words.moveDown(label)}
            size="sm"
            disabled={busy || position === total}
            onClick={() => {
              actions.move(account, 1);
            }}
          >
            <JumpToEndIcon />
          </IconButton>
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Switch
          label={words.use(label)}
          checked={account.enabled}
          disabled={busy}
          onCheckedChange={(enabled) => {
            actions.update(account, `use:${account.id}`, { enabled });
          }}
        />
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            disabled={busy}
            onClick={() => {
              actions.check(account);
            }}
          >
            <RefreshIcon size="button" />
            {changes.busyKey === `check:${account.id}` ? words.checking : words.check(label)}
          </Button>
          {account.id === DEFAULT_ACCOUNT_ID ? null : (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                actions.askToRemove(account);
              }}
            >
              <RemoveIcon size="button" />
              {words.remove(label)}
            </Button>
          )}
        </span>
      </div>
      {changes.failedAccountId === account.id && !busy ? (
        <FailureNotice summary={words.changeFailed} error={changes.error} />
      ) : null}
      <Collapsible summary={words.projects(label)} contentClassName="flex flex-col gap-3 pt-2">
        <Checkbox
          label={words.everyProject}
          checked={everyProject}
          disabled={busy}
          onCheckedChange={(every) => {
            actions.update(account, `projects:${account.id}`, {
              allowedProjectIds: every ? null : projects.map((project) => project.id),
            });
          }}
        />
        {everyProject ? null : (
          <ul aria-label={words.onlySome} className="flex flex-col gap-1.5 pl-1">
            {projects.map((project) => (
              <li key={project.id}>
                <Checkbox
                  label={project.name}
                  checked={allowed.includes(project.id)}
                  disabled={busy}
                  onCheckedChange={(checked) => {
                    actions.update(account, `projects:${account.id}`, {
                      allowedProjectIds: checked
                        ? [...allowed, project.id]
                        : allowed.filter((id) => id !== project.id),
                    });
                  }}
                />
              </li>
            ))}
          </ul>
        )}
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (typedName === '' || typedName === account.label) return;
            actions.update(account, `rename:${account.id}`, { label: typedName });
          }}
        >
          <div className="min-w-0 flex-1 basis-48">
            <TextField
              label={words.rename(label)}
              value={name}
              maxLength={60}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </div>
          <Button
            type="submit"
            size="sm"
            disabled={busy || typedName === '' || typedName === account.label}
          >
            {words.saveName}
          </Button>
        </form>
      </Collapsible>
    </li>
  );
}
