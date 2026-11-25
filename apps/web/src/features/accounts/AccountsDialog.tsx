import { accountsInOrder, limitsInEffect } from '@crowd-control/core';
import {
  type Account,
  DEFAULT_ACCOUNT_SWITCHING,
  type AccountResponse,
} from '@crowd-control/protocol';
import { Banner, Button, Dialog, Select, Switch, TextField, WarningIcon } from '@crowd-control/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { signalGuide } from '../../guides/signals.ts';
import { useNow } from '../../lib/useNow.ts';
import { projectsInOrder } from '../../lib/workspaceViews.ts';
import { messages } from '../../messages.ts';
import { useApiClient, usePanelStore } from '../../panelContext.ts';
import { useSaveSettings } from '../settings/useSaveSettings.ts';
import { AccountRow, type AccountRowActions } from './AccountRow.tsx';
import { accountLabel } from './accountWords.ts';
import { SignInSteps } from './SignInSteps.tsx';
import { useAccountChanges } from './useAccountChanges.ts';

const words = messages.accounts;
const WHOLE = 100;
const THRESHOLDS = [0.75, 0.8, 0.85, 0.9, 0.95];
const ADD_KEY = 'add';

function inPercent(threshold: number): string {
  return String(Math.round(threshold * WHOLE));
}

export interface AccountsDialogProps {
  onClose: () => void;
  signInTo?: string;
}

export function AccountsDialog({ onClose, signInTo }: AccountsDialogProps) {
  const client = useApiClient();
  const workspace = usePanelStore((state) => state.workspace);
  const accounts = useMemo(() => accountsInOrder(workspace), [workspace]);
  const projects = useMemo(() => projectsInOrder(workspace), [workspace]);
  const switching = workspace.settings.accountSwitching ?? DEFAULT_ACCOUNT_SWITCHING;
  const changes = useAccountChanges();
  const settings = useSaveSettings();
  const [newName, setNewName] = useState('');
  const [signInCommands, setSignInCommands] = useState<Record<string, string>>({});
  const [toRemove, setToRemove] = useState<Account | null>(null);
  const [idsAtOpening] = useState(() => accounts.map((account) => account.id));
  const cancelRemoval = useRef<HTMLButtonElement>(null);
  const openedAt = useState(() => Date.now())[0];
  const now = useNow() ?? openedAt;

  const noteSignIn = (response: AccountResponse) => {
    const { account, loginCommand } = response;
    setSignInCommands((known) => {
      const { [account.id]: _forgotten, ...others } = known;
      return account.identity === null && loginCommand !== null
        ? { ...others, [account.id]: loginCommand }
        : others;
    });
  };

  useEffect(() => {
    let closed = false;
    signalGuide('accounts-opened');
    for (const accountId of idsAtOpening) {
      client.checkAccount(accountId).then(
        (response) => {
          if (!closed) noteSignIn(response);
        },
        () => undefined,
      );
    }
    return () => {
      closed = true;
    };
  }, [client, idsAtOpening]);

  const actions: AccountRowActions = {
    update: (account, key, body) => {
      changes.start({
        key,
        accountId: account.id,
        run: () => client.updateAccount(account.id, body),
      });
    },
    move: (account, step) => {
      const ids = accounts.map((candidate) => candidate.id);
      const from = ids.indexOf(account.id);
      const to = from + step;
      const other = ids[to];
      if (from < 0 || other === undefined) return;
      ids[to] = account.id;
      ids[from] = other;
      changes.start({
        key: `move:${account.id}`,
        accountId: account.id,
        run: () => client.orderAccounts(ids),
      });
    },
    check: (account) => {
      changes.start({
        key: `check:${account.id}`,
        accountId: account.id,
        run: () => client.checkAccount(account.id).then(noteSignIn),
      });
    },
    askToRemove: setToRemove,
  };

  const typedName = newName.trim();
  const add = () => {
    if (typedName === '') return;
    changes.start(
      { key: ADD_KEY, accountId: null, run: () => client.addAccount(typedName).then(noteSignIn) },
      () => {
        setNewName('');
      },
    );
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={words.title}
      description={words.intro}
      closeLabel={messages.close}
      size="lg"
    >
      <div className="flex flex-col gap-5">
        <ul
          aria-label={words.orderLabel}
          data-tour="accounts-order"
          className="flex flex-col gap-2"
        >
          {accounts.map((account, index) => (
            <AccountRow
              key={account.id}
              account={account}
              position={index + 1}
              total={accounts.length}
              limits={limitsInEffect(workspace, account.id, new Date(now))}
              now={now}
              sessionThreshold={switching.sessionThreshold}
              projects={projects}
              changes={changes}
              actions={actions}
            />
          ))}
        </ul>
        {accounts.map((account) => {
          const command = signInCommands[account.id];
          return command === undefined || account.identity !== null ? null : (
            <SignInSteps
              key={account.id}
              label={accountLabel(account)}
              command={command}
              takesFocus={account.id === signInTo}
              onLeave={onClose}
            />
          );
        })}
        <form
          data-tour="accounts-add"
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            add();
          }}
        >
          <div className="min-w-0 flex-1 basis-56">
            <TextField
              label={words.newName}
              value={newName}
              maxLength={60}
              onChange={(event) => {
                setNewName(event.target.value);
              }}
            />
          </div>
          <Button type="submit" disabled={changes.busyKey !== null || typedName === ''}>
            {changes.busyKey === ADD_KEY ? words.adding : words.add}
          </Button>
        </form>
        {changes.failedAccountId === null && changes.busyKey === null ? (
          <FailureNotice summary={words.addFailed} error={changes.error} />
        ) : null}
        <section
          aria-label={words.switching}
          data-tour="accounts-switching"
          className="flex flex-col gap-3"
        >
          <Switch
            label={words.switchAlone}
            checked={switching.automatic}
            disabled={settings.saving}
            onCheckedChange={(automatic) => {
              settings.save({ accountSwitching: { ...switching, automatic } });
            }}
          />
          <Select
            label={words.threshold}
            value={inPercent(switching.sessionThreshold)}
            disabled={!switching.automatic || settings.saving}
            options={THRESHOLDS.map((threshold) => ({
              value: inPercent(threshold),
              label: words.percent(Math.round(threshold * WHOLE)),
            }))}
            onValueChange={(value) => {
              settings.save({
                accountSwitching: { ...switching, sessionThreshold: Number(value) / WHOLE },
              });
            }}
          />
          {settings.failed ? (
            <FailureNotice summary={messages.settings.saveFailed} error={settings.error} />
          ) : null}
        </section>
        <div className="flex flex-col gap-2">
          <Banner tone="neutral" icon={<WarningIcon />}>
            {words.cautionCode}
          </Banner>
          <Banner tone="neutral" icon={<WarningIcon />}>
            {words.cautionTerms}
          </Banner>
        </div>
      </div>
      {toRemove === null ? null : (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setToRemove(null);
          }}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            cancelRemoval.current?.focus();
          }}
          title={words.removeTitle}
          description={words.removeQuestion(accountLabel(toRemove))}
          closeLabel={messages.close}
          size="sm"
          footer={
            <>
              <Button
                ref={cancelRemoval}
                variant="ghost"
                className="ml-auto"
                onClick={() => {
                  setToRemove(null);
                }}
              >
                {words.cancel}
              </Button>
              <Button
                variant="danger"
                disabled={changes.busyKey !== null}
                onClick={() => {
                  changes.start(
                    {
                      key: `remove:${toRemove.id}`,
                      accountId: toRemove.id,
                      run: () => client.removeAccount(toRemove.id),
                    },
                    () => {
                      setToRemove(null);
                    },
                  );
                }}
              >
                {changes.busyKey === `remove:${toRemove.id}` ? words.removing : words.removeConfirm}
              </Button>
            </>
          }
        >
          {changes.failedAccountId === toRemove.id && changes.busyKey === null ? (
            <FailureNotice summary={words.changeFailed} error={changes.error} />
          ) : null}
        </Dialog>
      )}
    </Dialog>
  );
}
