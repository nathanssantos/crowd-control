import type { ObservationStatus } from '@crowd-control/protocol';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/errors.ts';
import type { ApiClient } from '../../api/client.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { ObservationPage } from './ObservationPage.tsx';

function status(overrides: Partial<ObservationStatus> = {}): ObservationStatus {
  return {
    state: 'not_installed',
    settingsFile: '/home/dev/.claude/settings.json',
    settingsFileExists: true,
    fingerprint: 'abc',
    hooks: [{ event: 'SessionStart', matcher: null, command: 'curl' }],
    adds: '{ "hooks": { "SessionStart": [] } }',
    otherHooks: 2,
    rewritesLayout: false,
    secretFile: '/home/dev/.crowd-control/hooks/observation.curl',
    backupDirectory: '/home/dev/.crowd-control/hooks/backups',
    hooksDisabled: false,
    claudeVersion: '2.1.332',
    oldestClaudeVersion: '2.1.332',
    claudeVersionSupported: true,
    lastBackup: null,
    lastEventAt: null,
    ...overrides,
  };
}

function renderPage(shown: ObservationStatus, calls: Partial<ApiClient> = {}) {
  renderWithPanel(<ObservationPage />, {
    client: fakeClient({ observation: () => Promise.resolve(shown), ...calls }),
  });
  return userEvent.setup();
}

describe('before anything is written', () => {
  it('shows the file, the exact text, what stays, where the secret and the copy go', async () => {
    renderPage(status());
    expect(await screen.findByText('/home/dev/.claude/settings.json')).toBeInTheDocument();
    expect(screen.getByText('{ "hooks": { "SessionStart": [] } }')).toBeInTheDocument();
    expect(screen.getByText('Os 2 hooks que você já tem ficam como estão.')).toBeInTheDocument();
    expect(screen.getByText('/home/dev/.crowd-control/hooks/observation.curl')).toBeInTheDocument();
    expect(screen.getByText('/home/dev/.crowd-control/hooks/backups')).toBeInTheDocument();
    expect(screen.getByText(/nunca inicia agente/)).toBeInTheDocument();
    expect(screen.getByText('Desligada')).toBeInTheDocument();
  });

  it('says the sessions show in the Sessões list of VS Code, and that a stopped service loses the notice', async () => {
    renderPage(status());
    expect(
      await screen.findByText(/A sessão aparece na lista "Sessões" do VS Code, só para leitura\./),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(
        'Com o serviço fora do ar, o terminal segue igual: o aviso se perde e nada aparece.',
      ),
    ).toBeInTheDocument();
  });

  it('a file that does not exist yet is announced as new', async () => {
    renderPage(status({ settingsFileExists: false }));
    expect(await screen.findByText(/será criado/)).toBeInTheDocument();
  });

  it('writes only after the click, once, on the file that was shown', async () => {
    const installObservation = vi
      .fn<ApiClient['installObservation']>()
      .mockReturnValue(new Promise(() => undefined));
    renderPage(status(), { installObservation });
    const button = await screen.findByRole('button', { name: 'Gravar os hooks' });
    expect(installObservation).not.toHaveBeenCalled();
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => {
      expect(installObservation).toHaveBeenCalledTimes(1);
    });
    expect(installObservation).toHaveBeenCalledWith('abc');
  });

  it('after the click says it is on, how to undo and that nothing arrived yet', async () => {
    const user = renderPage(status(), {
      installObservation: () =>
        Promise.resolve(status({ state: 'installed', lastBackup: '/backups/settings-1.json' })),
    });
    await user.click(await screen.findByRole('button', { name: 'Gravar os hooks' }));
    expect(await screen.findByText('Ligada')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Gravado. Sessões novas do terminal já aparecem na lista "Sessões" do VS Code.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Desfazer' })).toBeInTheDocument();
    expect(screen.getByText(/Nenhum aviso recebido ainda/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'O que está gravado' })).toBeInTheDocument();
    expect(screen.getByText('Última cópia: /backups/settings-1.json')).toBeInTheDocument();
  });

  it('a file that changed meanwhile is not written, and the reason is shown', async () => {
    const user = renderPage(status(), {
      installObservation: () =>
        Promise.reject(
          new ApiError({ status: 400, code: 'refused', message: 'the settings file changed' }),
        ),
    });
    await user.click(await screen.findByRole('button', { name: 'Gravar os hooks' }));
    expect(await screen.findByText('Nada foi gravado.')).toBeInTheDocument();
    expect(screen.getByText('the settings file changed')).toBeInTheDocument();
  });
});

describe('what the page warns about', () => {
  it.each([
    ['a file it cannot read', { state: 'unreadable' }, /não está no formato esperado/],
    ['every hook turned off', { hooksDisabled: true }, /disableAllHooks/],
    ['a layout that changes', { rewritesLayout: true }, /formatação do arquivo muda/],
    [
      'an old claude code',
      { claudeVersion: '2.0.1', claudeVersionSupported: false },
      /O seu Claude Code é o 2\.0\.1/,
    ],
    [
      'a claude code it did not find',
      { claudeVersion: null, claudeVersionSupported: null },
      /Não achei o Claude Code/,
    ],
    ['hooks of another version', { state: 'outdated' }, /outra versão do painel/],
  ] as const)('%s', async (_what, overrides, text) => {
    renderPage(status(overrides));
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('a file it cannot read offers no way to write', async () => {
    renderPage(status({ state: 'unreadable' }));
    await screen.findByText(/não está no formato esperado/);
    expect(screen.queryByRole('button', { name: 'Gravar os hooks' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Desfazer' })).not.toBeInTheDocument();
  });

  it('an old claude code holds the button', async () => {
    renderPage(status({ claudeVersion: '2.0.1', claudeVersionSupported: false }));
    expect(await screen.findByRole('button', { name: 'Gravar os hooks' })).toBeDisabled();
  });
});

describe('undoing', () => {
  it('takes the hooks out of the file that was shown and says so', async () => {
    const uninstallObservation = vi
      .fn<ApiClient['uninstallObservation']>()
      .mockResolvedValue(status({ fingerprint: 'clean' }));
    const user = renderPage(status({ state: 'installed', fingerprint: 'with-hooks' }), {
      uninstallObservation,
    });
    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    expect(uninstallObservation).toHaveBeenCalledWith('with-hooks');
    expect(await screen.findByText(/não tem mais nada do painel/)).toBeInTheDocument();
  });

  it('says when the last event arrived', async () => {
    renderPage(status({ state: 'installed', lastEventAt: new Date().toISOString() }));
    expect(await screen.findByText(/Último aviso recebido/)).toBeInTheDocument();
  });

  it('hooks of another version can be updated or undone', async () => {
    renderPage(status({ state: 'outdated' }));
    expect(await screen.findByRole('button', { name: 'Gravar a versão nova' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Desfazer' })).toBeEnabled();
  });
});

describe('when the file cannot be reached', () => {
  it('the page says so and offers another try', async () => {
    renderPage(status(), {
      observation: () =>
        Promise.reject(new ApiError({ status: 500, code: 'failed', message: 'no access' })),
    });
    expect(
      await screen.findByText('Não deu para ler a configuração do Claude Code.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });
});
