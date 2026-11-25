import { emptyWorkspace } from '@crowd-control/core';
import { type DomainEvent, USAGE_LIMIT_OUTCOME } from '@crowd-control/protocol';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createPanelStore } from '../../store/panelStore.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { envelopes, shopStarted } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { SessionPage } from '../session/SessionPage.tsx';

const PERSONAL: DomainEvent = {
  type: 'account.saved',
  payload: {
    account: {
      id: 'acc-2',
      label: 'Pessoal',
      configDirectory: '/home/dev/accounts/acc-2',
      enabled: true,
      allowedProjectIds: null,
      identity: null,
    },
  },
};

function onAccount(
  accountId: string,
  previousAccountId: string | null,
  reason: 'started' | 'limit_reached' | 'near_limit' | 'preferred_back' | 'not_available',
): DomainEvent {
  return {
    type: 'session.account_changed',
    payload: {
      sessionId: 's1',
      accountId,
      previousAccountId,
      reason,
      limitType: 'five_hour',
      resetsAt: '2026-11-25T16:00:00.000Z',
    },
  };
}

function initialized(): DomainEvent {
  return {
    type: 'session.initialized',
    payload: {
      sessionId: 's1',
      claudeSessionId: 'c1',
      claudeCodeVersion: '2.1.0',
      model: 'model-x',
      effort: null,
      permissionMode: 'default',
      cwd: '/repos/shop',
      authentication: 'none',
      skills: [],
      slashCommands: [],
      agents: [],
      mcpServers: [],
    },
  };
}

function renderSession(events: DomainEvent[]) {
  const history = envelopes([...shopStarted, initialized(), ...events]);
  const store = createPanelStore();
  store.getState().seedWorkspace(emptyWorkspace());
  for (const event of history) store.getState().applyEvent(event);
  renderWithPanel(<SessionPage />, {
    client: fakeClient({ sessionEvents: () => Promise.resolve(history) }),
    store,
    path: '/sessions/s1',
    routePattern: '/sessions/:sessionId',
  });
  return userEvent.setup();
}

describe('account of a session', () => {
  it('with one account, neither the header nor the details mention an account', async () => {
    const user = renderSession([onAccount('default', null, 'started')]);
    await screen.findByRole('region', { name: 'Conversa' });
    expect(screen.getByRole('banner', { hidden: true })).not.toHaveTextContent(/conta /);
    await user.click(screen.getByRole('tab', { name: 'Detalhes' }));
    expect(screen.queryByText('Conta')).toBeNull();
  });

  it('with two accounts, the header and the details say which one the session is on', async () => {
    const user = renderSession([PERSONAL, onAccount('acc-2', null, 'started')]);
    await screen.findByRole('region', { name: 'Conversa' });
    expect(screen.getByText('conta Pessoal')).toBeVisible();
    await user.click(screen.getByRole('tab', { name: 'Detalhes' }));
    const details = screen.getByRole('tabpanel', { name: 'Detalhes' });
    expect(within(details).getByText('Conta')).toBeVisible();
    expect(within(details).getByText('Pessoal')).toBeVisible();
  });

  it('the first account of a session is not announced as a change', async () => {
    renderSession([PERSONAL, onAccount('default', null, 'started')]);
    const conversation = await screen.findByRole('region', { name: 'Conversa' });
    expect(conversation).not.toHaveTextContent(/passou esta sessão|voltou para a conta/);
  });

  it('a session moved by the limit says where it went, why and when the limit comes back', async () => {
    renderSession([
      PERSONAL,
      onAccount('default', null, 'started'),
      onAccount('acc-2', 'default', 'limit_reached'),
    ]);
    expect(
      await screen.findByText(
        /^O painel passou esta sessão para a conta Pessoal: a conta Conta desta máquina atingiu o limite da sessão, que volta às \d{2}:\d{2}\.$/,
      ),
    ).toBeVisible();
  });

  it('a session that went back to the preferred account says so', async () => {
    renderSession([
      PERSONAL,
      onAccount('acc-2', null, 'started'),
      onAccount('default', 'acc-2', 'preferred_back'),
    ]);
    expect(
      await screen.findByText(
        'A sessão voltou para a conta Conta desta máquina, que tem folga de novo.',
      ),
    ).toBeVisible();
  });

  it('a session moved from an account that was removed since names it as removed', async () => {
    renderSession([
      PERSONAL,
      onAccount('acc-2', null, 'started'),
      onAccount('default', 'acc-2', 'not_available'),
      { type: 'account.removed', payload: { accountId: 'acc-2' } },
    ]);
    expect(
      await screen.findByText(
        /a conta uma conta removida não pode mais trabalhar neste projeto\.$/,
      ),
    ).toBeVisible();
  });

  it('a turn stopped by the limit of the account is a neutral divider, not a failure', async () => {
    renderSession([
      {
        type: 'turn.finished',
        payload: {
          sessionId: 's1',
          outcome: USAGE_LIMIT_OUTCOME,
          isError: false,
          result: '',
          costUsd: 0,
          durationMs: 1200,
          turns: 1,
          inputTokens: 0,
          outputTokens: 0,
        },
      },
    ]);
    expect(
      await screen.findByText('Turno parado pelo limite da conta · continua em outra conta'),
    ).toBeVisible();
    expect(screen.queryByText('O turno terminou com erro')).toBeNull();
    expect(screen.queryByText('Turno concluído')).toBeNull();
  });

  it.each([
    [
      '2026-11-25T16:00:00.000Z',
      /^Todas as contas estão no limite\. A primeira volta às \d{2}:\d{2}\.$/,
    ],
    ['', /^Todas as contas estão no limite\.$/],
  ])(
    'every account at its limit is announced, with the time when known (%s)',
    async (text, sentence) => {
      renderSession([
        {
          type: 'session.notice',
          payload: { sessionId: 's1', code: 'accounts_exhausted', level: 'warning', text },
        },
      ]);
      expect(await screen.findByText(sentence)).toBeVisible();
    },
  );
});
