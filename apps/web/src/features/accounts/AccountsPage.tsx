import { accountsInOrder, limitsInEffect } from '@crowd-control/core';
import {
  type Account,
  type AccountResponse,
  DEFAULT_ACCOUNT_SWITCHING,
} from '@crowd-control/protocol';
import { Banner, Button, Dialog, TextField, WarningIcon } from '@crowd-control/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ApiClient } from '../../api/client.ts';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { useNow } from '../../lib/useNow.ts';
import { projectsInOrder } from '../../lib/workspaceViews.ts';
import { messages } from '../../messages.ts';
import { useApiClient, usePanelStore } from '../../panelContext.ts';
import { AccountRow, type AccountRowActions } from './AccountRow.tsx';
import { accountLabel } from './accountWords.ts';
import { SignInSteps } from './SignInSteps.tsx';
import { type AccountChanges, useAccountChanges } from './useAccountChanges.ts';

const words = messages.accounts;
const ADD_KEY = 'add';

type NoteSignIn = (response: AccountResponse) => void;

function useSignInCommands(accounts: Account[]) {
  const client = useApiClient();
  const [signInCommands, setSignInCommands] = useState<Record<string, string>>({});
  const [idsAtOpening] = useState(() => accounts.map((account) => account.id));

  const noteSignIn: NoteSignIn = (response) => {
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

  return { signInCommands, noteSignIn };
}

interface RowActionsOptions {
  client: ApiClient;
  accounts: Account[];
  changes: AccountChanges;
  noteSignIn: NoteSignIn;
  askToRemove: (account: Account) => void;
}

function rowActions({
  client,
  accounts,
  changes,
  noteSignIn,
  askToRemove,
}: RowActionsOptions): AccountRowActions {
  return {
    update: ({ account, key, body }) => {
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
    askToRemove,
  };
}

interface NewAccountFormProps {
  changes: AccountChanges;
  noteSignIn: NoteSignIn;
}

function NewAccountForm({ changes, noteSignIn }: NewAccountFormProps) {
  const client = useApiClient();
  const [newName, setNewName] = useState('');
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
    <form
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
  );
}

interface RemoveAccountDialogProps {
  account: Account;
  changes: AccountChanges;
  onClose: () => void;
}

function RemoveAccountDialog({ account, changes, onClose }: RemoveAccountDialogProps) {
  const client = useApiClient();
  const cancelRemoval = useRef<HTMLButtonElement>(null);
  const removeKey = `remove:${account.id}`;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        cancelRemoval.current?.focus();
      }}
      title={words.removeTitle}
      description={words.removeQuestion(accountLabel(account))}
      closeLabel={messages.close}
      size="sm"
      footer={
        <>
          <Button ref={cancelRemoval} variant="ghost" className="ml-auto" onClick={onClose}>
            {words.cancel}
          </Button>
          <Button
            variant="danger"
            disabled={changes.busyKey !== null}
            onClick={() => {
              changes.start(
                {
                  key: removeKey,
                  accountId: account.id,
                  run: () => client.removeAccount(account.id),
                },
                onClose,
              );
            }}
          >
            {changes.busyKey === removeKey ? words.removing : words.removeConfirm}
          </Button>
        </>
      }
    >
      {changes.failedAccountId === account.id && changes.busyKey === null ? (
        <FailureNotice summary={words.changeFailed} error={changes.error} />
      ) : null}
    </Dialog>
  );
}

interface SignInListProps {
  accounts: Account[];
  signInCommands: Record<string, string>;
}

function SignInList({ accounts, signInCommands }: SignInListProps) {
  return accounts.map((account) => {
    const command = signInCommands[account.id];
    return command === undefined || account.identity !== null ? null : (
      <SignInSteps key={account.id} label={accountLabel(account)} command={command} />
    );
  });
}

interface AccountListProps {
  accounts: Account[];
  now: number;
  sessionThreshold: number;
  changes: AccountChanges;
  actions: AccountRowActions;
}

function AccountList({ accounts, now, sessionThreshold, changes, actions }: AccountListProps) {
  const workspace = usePanelStore((state) => state.workspace);
  const projects = useMemo(() => projectsInOrder(workspace), [workspace]);
  return (
    <ul aria-label={words.orderLabel} className="flex flex-col gap-2">
      {accounts.map((account, index) => (
        <AccountRow
          key={account.id}
          account={account}
          position={index + 1}
          total={accounts.length}
          limits={limitsInEffect(workspace, { accountId: account.id, now: new Date(now) })}
          now={now}
          sessionThreshold={sessionThreshold}
          projects={projects}
          changes={changes}
          actions={actions}
        />
      ))}
    </ul>
  );
}

export function AccountsPage() {
  const client = useApiClient();
  const workspace = usePanelStore((state) => state.workspace);
  const accounts = useMemo(() => accountsInOrder(workspace), [workspace]);
  const switching = workspace.settings.accountSwitching ?? DEFAULT_ACCOUNT_SWITCHING;
  const changes = useAccountChanges();
  const [toRemove, setToRemove] = useState<Account | null>(null);
  const openedAt = useState(() => Date.now())[0];
  const now = useNow() ?? openedAt;
  useDocumentTitle(words.title);
  const { signInCommands, noteSignIn } = useSignInCommands(accounts);
  const actions = rowActions({ client, accounts, changes, noteSignIn, askToRemove: setToRemove });

  return (
    <div className="relative h-full overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
        <div className="flex flex-col gap-2">
          <h1 className="text-sm font-semibold tracking-title">{words.title}</h1>
          <p className="text-dense text-pretty text-ink-muted">{words.intro}</p>
        </div>
        <AccountList
          accounts={accounts}
          now={now}
          sessionThreshold={switching.sessionThreshold}
          changes={changes}
          actions={actions}
        />
        <SignInList accounts={accounts} signInCommands={signInCommands} />
        <NewAccountForm changes={changes} noteSignIn={noteSignIn} />
        {changes.failedAccountId === null && changes.busyKey === null ? (
          <FailureNotice summary={words.addFailed} error={changes.error} />
        ) : null}
        <Banner tone="neutral" icon={<WarningIcon />}>
          {words.cautionCode}
        </Banner>
      </div>
      {toRemove === null ? null : (
        <RemoveAccountDialog
          account={toRemove}
          changes={changes}
          onClose={() => {
            setToRemove(null);
          }}
        />
      )}
    </div>
  );
}
